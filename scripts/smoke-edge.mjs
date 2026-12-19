/**
 * Optional end-to-end smoke test for the extension.
 *
 * Launches headless Microsoft Edge with the unpacked extension, opens the side
 * panel page as a normal tab, then exercises page extraction, selection
 * extraction and a mocked streaming chat request. No real API key is used.
 *
 * Run with: node scripts/smoke-edge.mjs
 */

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const edgePath = process.env.EDGE_PATH
  || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const debugPort = Number(process.env.EDGE_DEBUG_PORT || 9333);
const profileDir = path.join(os.tmpdir(), `dsh-edge-ext-profile-${process.pid}`);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class Cdp {
  constructor(url) {
    this.url = url;
    this.nextId = 0;
    this.pending = new Map();
    this.listeners = new Map();
    this.ws = null;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url);
      this.ws = ws;
      const timer = setTimeout(() => reject(new Error('CDP connection timed out')), 10000);
      ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve();
      });
      ws.addEventListener('error', (event) => {
        clearTimeout(timer);
        reject(new Error(`CDP websocket error: ${event.message || 'unknown'}`));
      });
      ws.addEventListener('message', (event) => {
        const message = JSON.parse(event.data);
        if (message.id && this.pending.has(message.id)) {
          const { resolve: done, reject: fail } = this.pending.get(message.id);
          this.pending.delete(message.id);
          if (message.error) fail(new Error(message.error.message));
          else done(message.result);
        } else if (message.method) {
          for (const listener of this.listeners.get(message.method) || []) {
            listener(message.params);
          }
        }
      });
    });
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.nextId;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method, listener) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(listener);
  }

  close() {
    try {
      this.ws?.close();
    } catch {
      // Ignore.
    }
  }
}

async function getJson(pathname) {
  const response = await fetch(`http://127.0.0.1:${debugPort}${pathname}`);
  if (!response.ok) throw new Error(`DevTools HTTP ${response.status}`);
  return response.json();
}

async function evaluate(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  }
  return result.result?.value;
}

async function waitFor(check, timeoutMs, label) {
  const started = Date.now();
  let lastError;
  while (Date.now() - started < timeoutMs) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`);
}

function assert(condition, message) {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

const results = [];
function pass(message) {
  results.push(message);
  console.log(`PASS  ${message}`);
}

let edgeProcess;
let server;

try {
  if (!existsSync(edgePath)) throw new Error(`Edge not found at ${edgePath}`);
  if (existsSync(profileDir)) rmSync(profileDir, { recursive: true, force: true });

  server = http.createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(`<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><title>测试页面</title></head>
<body>
  <nav>导航栏噪声</nav>
  <article>
    <h1>文章标题</h1>
    <p id="p1">这是第一段正文，用于测试整页读取。</p>
    <p id="p2">第二段正文，包含一些内容。</p>
  </article>
  <script>window.__noise = 1;</script>
</body>
</html>`);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const pageUrl = `http://127.0.0.1:${server.address().port}/test`;

  edgeProcess = spawn(edgePath, [
    '--headless=new',
    '--disable-gpu',
    '--disable-sync',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${profileDir}`,
    `--disable-extensions-except=${root}`,
    `--load-extension=${root}`,
    `--remote-debugging-port=${debugPort}`,
    '--remote-allow-origins=*',
    'about:blank'
  ], { stdio: 'ignore' });

  const extensionId = await waitFor(async () => {
    const targets = await getJson('/json/list');
    for (const target of targets) {
      if (target.type !== 'service_worker' || !target.url.endsWith('/background.js')) continue;
      const cdp = new Cdp(target.webSocketDebuggerUrl);
      try {
        await cdp.connect();
        const name = await Promise.race([
          evaluate(cdp, 'chrome.runtime.getManifest().name'),
          sleep(3000).then(() => null)
        ]);
        if (name === 'DeepSeek 侧边栏') return new URL(target.url).host;
      } catch {
        // Try the next service worker.
      } finally {
        cdp.close();
      }
    }
    return null;
  }, 20000, 'the extension service worker');

  pass(`extension loaded (${extensionId})`);

  const targets = await getJson('/json/list');
  const initialPage = targets.find((target) => target.type === 'page' && target.url === 'about:blank');
  assert(initialPage, 'no about:blank page target found');

  const page = new Cdp(initialPage.webSocketDebuggerUrl);
  await page.connect();
  const exceptions = [];
  page.on('Runtime.exceptionThrown', (payload) => {
    exceptions.push(payload.exceptionDetails?.exception?.description || payload.exceptionDetails?.text);
  });
  await page.send('Page.enable');
  await page.send('Runtime.enable');
  await page.send('Page.navigate', { url: `chrome-extension://${extensionId}/sidepanel.html` });

  await waitFor(async () => {
    const state = await evaluate(page, `({
      ready: document.readyState,
      options: document.querySelectorAll('#modelSelect option').length
    })`);
    return state.ready === 'complete' && state.options === 2;
  }, 15000, 'side panel page to load');

  await sleep(400);
  const initial = await evaluate(page, `({
    title: document.title,
    models: document.querySelectorAll('#modelSelect option').length,
    efforts: document.querySelectorAll('#effortSelect option').length,
    modalOpen: !document.getElementById('settingsModal').classList.contains('hidden')
  })`);
  assert(initial.title === 'DeepSeek 侧边栏', `unexpected title ${initial.title}`);
  assert(initial.models === 2, 'model list did not populate');
  assert(initial.efforts === 3, 'effort list did not populate');
  assert(initial.modalOpen === true, 'settings modal should open when no API key is stored');
  pass('side panel boots and opens the settings dialog without a key');

  await evaluate(page, `chrome.storage.local.set({ dsApiKey: 'sk-test', dsConversation: [] })`);
  await page.send('Page.reload');
  await waitFor(async () => {
    const state = await evaluate(page, `({
      ready: document.readyState,
      options: document.querySelectorAll('#modelSelect option').length,
      modalHidden: document.getElementById('settingsModal')?.classList.contains('hidden')
    })`);
    return state.ready === 'complete' && state.options === 2 && state.modalHidden === true;
  }, 15000, 'side panel to reload with the stored key');
  pass('settings dialog stays closed once a key is stored');

  // Open and activate the local test page.
  const version = await getJson('/json/version');
  const browser = new Cdp(version.webSocketDebuggerUrl);
  await browser.connect();
  const created = await browser.send('Target.createTarget', { url: pageUrl });
  const testTarget = await waitFor(async () => {
    const list = await getJson('/json/list');
    return list.find((target) => target.id === created.targetId);
  }, 10000, 'the local test page target');

  const testPage = new Cdp(testTarget.webSocketDebuggerUrl);
  await testPage.connect();
  await testPage.send('Runtime.enable');
  await waitFor(async () => {
    const state = await evaluate(testPage, `({
      ready: document.readyState,
      title: document.title,
      paragraph: document.getElementById('p2')?.textContent
    })`);
    return state.ready === 'complete' && state.title === '测试页面' && state.paragraph;
  }, 10000, 'the local test page to load');
  await sleep(600);

  const setup = await evaluate(page, `(async () => {
    const sideTab = await chrome.tabs.getCurrent();
    const tabs = await chrome.tabs.query({ url: 'http://127.0.0.1/*' });
    if (!sideTab || !tabs.length) return { error: 'tabs not found' };
    await chrome.tabs.move(tabs[0].id, { windowId: sideTab.windowId, index: -1 });
    await chrome.tabs.update(tabs[0].id, { active: true });
    return { testTabId: tabs[0].id, sideTabId: sideTab.id, windowId: sideTab.windowId };
  })()`);
  assert(!setup.error, `tab setup failed: ${setup.error}`);
  await sleep(500);

  const extracted = await evaluate(page, `(async () => {
    const tabs = await chrome.tabs.query({ url: 'http://127.0.0.1/*' });
    const result = await chrome.tabs.sendMessage(tabs[0].id, { type: 'DEEPSEEK_GET_PAGE' });
    return result;
  })()`);
  assert(extracted.ok === true, 'content script did not answer');
  assert(extracted.title === '测试页面', `unexpected extracted title ${extracted.title}`);
  assert(extracted.text.includes('文章标题'), 'page text is missing the article heading');
  assert(extracted.text.includes('第二段正文'), 'page text is missing paragraph text');
  assert(!extracted.text.includes('导航栏噪声'), 'page text should not include the nav chrome');
  pass('content script extracts the readable page text and skips nav chrome');

  await evaluate(page, `document.getElementById('readPageBtn').click()`);
  await sleep(700);
  const pageContextText = await evaluate(page, `document.getElementById('contextBar').innerText`);
  assert(pageContextText.includes('整页'), `context bar does not show page context: ${pageContextText}`);
  assert(pageContextText.includes('测试页面'), `context bar does not show page title: ${pageContextText}`);
  pass('"读取整页" attaches the page context to the UI');

  const selectedText = await evaluate(testPage, `(() => {
    const range = document.createRange();
    range.selectNodeContents(document.getElementById('p2'));
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    return selection.toString();
  })()`);
  assert(selectedText.includes('第二段正文'), 'could not create a text selection in the test page');

  await evaluate(page, `document.getElementById('readSelectionBtn').click()`);
  await sleep(700);
  const selectionContextText = await evaluate(page, `document.getElementById('contextBar').innerText`);
  assert(selectionContextText.includes('选区'), `context bar does not show selection context: ${selectionContextText}`);
  pass('"读取选区" attaches the selected text to the UI');

  await evaluate(page, `(() => {
    window.fetch = async (url, init) => {
      window.__capturedFetch = { url: String(url), body: init && init.body };
      const encoder = new TextEncoder();
      const payload = 'data: ' + JSON.stringify({ choices: [{ delta: { content: '**加粗**\\n\\n## 小节\\n\\n' } }] }) + '\\n\\n'
        + 'data: ' + JSON.stringify({ choices: [{ delta: { content: '\`code\` 结束' }, finish_reason: 'stop' }] }) + '\\n\\n'
        + 'data: [DONE]\\n\\n';
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode(payload));
          controller.close();
        }
      });
      return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    };
    const input = document.getElementById('input');
    input.value = '请总结这段选中内容';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('sendBtn').click();
    return true;
  })()`);
  await sleep(1500);

  const sendResult = await evaluate(page, `(async () => {
    const captured = window.__capturedFetch;
    const stored = await chrome.storage.local.get(['dsConversation']);
    const messages = document.querySelectorAll('.msg');
    const last = messages[messages.length - 1];
    return {
      capturedUrl: captured && captured.url,
      capturedBody: captured && captured.body,
      messageCount: messages.length,
      lastAssistantText: last ? last.querySelector('.content')?.innerText : null,
      lastAssistantHtml: last ? last.querySelector('.content')?.innerHTML : null,
      sendHidden: document.getElementById('sendBtn').classList.contains('hidden'),
      stopHidden: document.getElementById('stopBtn').classList.contains('hidden'),
      status: document.getElementById('status').textContent,
      storedCount: Array.isArray(stored.dsConversation) ? stored.dsConversation.length : -1
    };
  })()`);

  assert(sendResult.capturedUrl === 'https://api.deepseek.com/chat/completions', `unexpected API URL ${sendResult.capturedUrl}`);
  const requestBody = JSON.parse(sendResult.capturedBody);
  assert(requestBody.model === 'deepseek-flash', 'unexpected model in request');
  assert(requestBody.stream === true, 'request should stream');
  assert(requestBody.thinking?.type === 'enabled', 'thinking should be enabled by default');
  const lastApiMessage = requestBody.messages[requestBody.messages.length - 1];
  assert(lastApiMessage.content.includes('【用户选中的网页内容】'), 'selection context is missing from the request');
  assert(lastApiMessage.content.includes('第二段正文'), 'selection text is missing from the request');
  assert(lastApiMessage.content.includes('请总结这段选中内容'), 'user question is missing from the request');
  assert(sendResult.messageCount === 2, `expected two rendered messages, got ${sendResult.messageCount}`);
  assert(sendResult.lastAssistantText.includes('加粗'), `unexpected assistant text: ${sendResult.lastAssistantText}`);
  assert(sendResult.lastAssistantHtml.includes('<strong>加粗</strong>'), 'bold Markdown was not rendered');
  assert(sendResult.lastAssistantHtml.includes('<h2>小节</h2>'), 'heading Markdown was not rendered');
  assert(sendResult.lastAssistantHtml.includes('<code>code</code>'), 'inline code Markdown was not rendered');
  assert(!sendResult.lastAssistantHtml.includes('**加粗**'), 'raw Markdown overwrote the final rendering');
  assert(sendResult.sendHidden === false && sendResult.stopHidden === true, 'streaming UI did not reset');
  assert(sendResult.status === '', `unexpected status text: ${sendResult.status}`);
  assert(sendResult.storedCount === 2, `conversation was not persisted (${sendResult.storedCount})`);
  pass('chat request carries the selected content and streams into the UI');

  assert(exceptions.length === 0, `page exceptions: ${exceptions.join(' | ')}`);
  pass('no uncaught exceptions in the side panel page');

  const screenshotDir = process.env.SMOKE_SCREENSHOT_DIR;
  if (screenshotDir) {
    mkdirSync(screenshotDir, { recursive: true });
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 420,
      height: 820,
      deviceScaleFactor: 2,
      mobile: false
    });
    await sleep(400);

    const capture = async (name) => {
      const shot = await page.send('Page.captureScreenshot', { format: 'png' });
      const target = path.join(screenshotDir, name);
      writeFileSync(target, Buffer.from(shot.data, 'base64'));
      console.log(`Screenshot: ${target}`);
    };

    await capture('preview-chat.png');

    await evaluate(page, `chrome.storage.local.set({ dsConversation: [] })`);
    await page.send('Page.reload');
    await waitFor(async () => {
      const state = await evaluate(page, `({
        ready: document.readyState,
        options: document.querySelectorAll('#modelSelect option').length,
        modalHidden: document.getElementById('settingsModal')?.classList.contains('hidden')
      })`);
      return state.ready === 'complete' && state.options === 2 && state.modalHidden === true;
    }, 15000, 'the empty-state screenshot');
    await sleep(400);
    await capture('preview-empty.png');
  }

  browser.close();
  page.close();
  testPage.close();
  console.log(`\nAll ${results.length} smoke checks passed.`);
} catch (error) {
  console.error(`\nSmoke test failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  try {
    server?.close();
  } catch {
    // Ignore.
  }
  if (edgeProcess?.pid) {
    try {
      spawnSync('taskkill', ['/PID', String(edgeProcess.pid), '/T', '/F'], { stdio: 'ignore' });
    } catch {
      // Ignore.
    }
  }
  await sleep(300);
  try {
    if (existsSync(profileDir)) rmSync(profileDir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup failures.
  }
}
