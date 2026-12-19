import {
  MODELS,
  EFFORTS,
  DEFAULT_BASE_URL,
  streamChat,
  buildApiMessages
} from './lib/deepseek.js';
import { renderMarkdown } from './lib/markdown.js';

const STORAGE = {
  apiKey: 'dsApiKey',
  baseUrl: 'dsBaseUrl',
  model: 'dsModel',
  thinking: 'dsThinking',
  effort: 'dsEffort',
  conversation: 'dsConversation'
};

const MAX_CONTEXT_CHARS = 20000;
const MAX_STORED_MESSAGES = 60;

const $ = (id) => document.getElementById(id);

const pageLabelEl = $('pageLabel');
const messagesEl = $('messages');
const emptyStateEl = $('emptyState');
const contextBarEl = $('contextBar');
const inputEl = $('input');
const sendBtnEl = $('sendBtn');
const stopBtnEl = $('stopBtn');
const statusEl = $('status');
const settingsModalEl = $('settingsModal');
const apiKeyInputEl = $('apiKeyInput');
const baseUrlInputEl = $('baseUrlInput');
const modelSelectEl = $('modelSelect');
const thinkingToggleEl = $('thinkingToggle');
const effortSelectEl = $('effortSelect');
const toastEl = $('toast');

const state = {
  apiKey: '',
  baseUrl: DEFAULT_BASE_URL,
  model: MODELS[0].id,
  thinking: true,
  effort: 'high',
  messages: [],
  context: null,
  streaming: false,
  abortController: null,
  activeTabId: null
};

let toastTimer = null;

function toast(message) {
  toastEl.textContent = message;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2800);
}

function setStatus(text) {
  statusEl.textContent = text || '';
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString('zh-CN');
}

function truncateText(text, max) {
  const value = String(text || '');
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

function populateSelects() {
  modelSelectEl.innerHTML = '';
  for (const model of MODELS) {
    const option = document.createElement('option');
    option.value = model.id;
    option.textContent = model.label;
    modelSelectEl.appendChild(option);
  }

  effortSelectEl.innerHTML = '';
  for (const effort of EFFORTS) {
    const option = document.createElement('option');
    option.value = effort.id;
    option.textContent = effort.label;
    effortSelectEl.appendChild(option);
  }
}

async function readStorage(keys) {
  try {
    return await chrome.storage.local.get(keys);
  } catch (error) {
    console.warn('[DeepSeek] Failed to read storage', error);
    return {};
  }
}

function writeStorage(values) {
  return chrome.storage.local.set(values).catch((error) => {
    console.warn('[DeepSeek] Failed to write storage', error);
  });
}

async function loadSettings() {
  const stored = await readStorage([
    STORAGE.apiKey,
    STORAGE.baseUrl,
    STORAGE.model,
    STORAGE.thinking,
    STORAGE.effort
  ]);

  if (typeof stored[STORAGE.apiKey] === 'string') state.apiKey = stored[STORAGE.apiKey];
  if (typeof stored[STORAGE.baseUrl] === 'string' && stored[STORAGE.baseUrl]) {
    state.baseUrl = stored[STORAGE.baseUrl];
  }
  if (MODELS.some((model) => model.id === stored[STORAGE.model])) {
    state.model = stored[STORAGE.model];
  }
  if (typeof stored[STORAGE.thinking] === 'boolean') state.thinking = stored[STORAGE.thinking];
  if (EFFORTS.some((effort) => effort.id === stored[STORAGE.effort])) {
    state.effort = stored[STORAGE.effort];
  }
}

async function loadConversation() {
  const stored = await readStorage([STORAGE.conversation]);
  const raw = stored[STORAGE.conversation];
  if (!Array.isArray(raw)) return;

  state.messages = raw
    .filter((message) => message && (message.role === 'user' || message.role === 'assistant'))
    .map((message) => ({
      role: message.role,
      content: typeof message.content === 'string' ? message.content : '',
      reasoning: typeof message.reasoning === 'string' ? message.reasoning : '',
      context: message.context && typeof message.context === 'object' ? message.context : null
    }));
}

function applySettingsToUi() {
  modelSelectEl.value = state.model;
  thinkingToggleEl.checked = state.thinking;
  effortSelectEl.value = state.effort;
  effortSelectEl.disabled = !state.thinking;
}

function persistConversation() {
  const messages = state.messages.slice(-MAX_STORED_MESSAGES);
  return writeStorage({ [STORAGE.conversation]: messages });
}

function contextSummary(context) {
  if (!context) return '';
  const label = context.type === 'selection' ? '选区' : '整页';
  const title = context.title || context.url || '网页';
  const length = (context.text || '').length;
  return `📄 已附带${label}：${title}（${formatNumber(length)} 字）`;
}

function createMessageElement(message, options = {}) {
  const streaming = Boolean(options.streaming);
  const row = document.createElement('div');
  row.className = `msg ${message.role}`;
  const bubble = document.createElement('div');
  bubble.className = 'bubble';

  if (message.role === 'user') {
    if (message.context) {
      const contextEl = document.createElement('div');
      contextEl.className = 'msg-context';
      contextEl.textContent = contextSummary(message.context);
      bubble.appendChild(contextEl);
    }
    const content = document.createElement('div');
    content.className = 'content';
    content.textContent = message.content || '';
    bubble.appendChild(content);
  } else {
    const details = document.createElement('details');
    details.className = 'reasoning hidden';
    const summary = document.createElement('summary');
    summary.textContent = '思考过程';
    const body = document.createElement('div');
    body.className = 'reasoning-body';
    details.append(summary, body);
    bubble.appendChild(details);

    if (message.reasoning) {
      details.classList.remove('hidden');
      body.textContent = message.reasoning;
      details.open = streaming;
    }

    const content = document.createElement('div');
    content.className = 'content';
    if (streaming) {
      content.classList.add('streaming-text');
      content.textContent = message.content || '…';
    } else {
      content.innerHTML = renderMarkdown(message.content || '');
    }
    bubble.appendChild(content);

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'copy-btn';
    copyBtn.textContent = '复制';
    copyBtn.classList.toggle('hidden', streaming);
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(message.content || '');
        toast('已复制');
      } catch {
        toast('复制失败');
      }
    });
    bubble.appendChild(copyBtn);
  }

  row.appendChild(bubble);
  return row;
}

function updateEmptyState() {
  const hasUserMessage = state.messages.some((message) => message.role === 'user');
  emptyStateEl.classList.toggle('hidden', hasUserMessage);
}

function renderConversation() {
  messagesEl.querySelectorAll('.msg').forEach((node) => node.remove());
  for (const message of state.messages) {
    messagesEl.appendChild(createMessageElement(message));
  }
  updateEmptyState();
  requestAnimationFrame(() => {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  });
}

function scrollToBottom(force = false) {
  const distance = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight;
  if (force || distance < 140) {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }
}

function scheduleScroll() {
  requestAnimationFrame(() => scrollToBottom(false));
}

function setStreamingUi(streaming) {
  state.streaming = streaming;
  sendBtnEl.classList.toggle('hidden', streaming);
  stopBtnEl.classList.toggle('hidden', !streaming);
  setStatus(streaming ? '思考中…' : '');
}

function createStreamPainter(handles, message) {
  let scheduled = false;
  let cancelled = false;

  const paint = () => {
    scheduled = false;
    if (cancelled) return;
    if (message.reasoning) {
      handles.reasoningDetails.classList.remove('hidden');
      handles.reasoningBody.textContent = message.reasoning;
      if (state.streaming) handles.reasoningDetails.open = true;
    }
    handles.contentEl.textContent = message.content || '…';
    scheduleScroll();
  };

  return {
    schedule() {
      if (scheduled || cancelled) return;
      scheduled = true;
      requestAnimationFrame(paint);
    },
    cancel() {
      // Stop a queued animation frame from overwriting the final Markdown
      // rendering after the stream has finished.
      cancelled = true;
    }
  };
}

function appendAssistantMessage(message) {
  const node = createMessageElement(message, { streaming: true });
  messagesEl.appendChild(node);
  return {
    node,
    contentEl: node.querySelector('.content'),
    reasoningDetails: node.querySelector('.reasoning'),
    reasoningBody: node.querySelector('.reasoning-body'),
    copyBtn: node.querySelector('.copy-btn')
  };
}

function finalizeAssistantMessage(handles, message) {
  handles.contentEl.classList.remove('streaming-text');
  handles.contentEl.innerHTML = renderMarkdown(message.content || '');
  if (message.reasoning) {
    handles.reasoningDetails.classList.remove('hidden');
    handles.reasoningBody.textContent = message.reasoning;
    handles.reasoningDetails.open = false;
  }
  handles.copyBtn?.classList.remove('hidden');
}

async function handleSend() {
  if (state.streaming) return;

  const question = inputEl.value.trim();
  if (!question) return;

  if (!state.apiKey) {
    openSettings();
    toast('请先填写 DeepSeek API Key');
    return;
  }

  const userMessage = {
    role: 'user',
    content: question,
    context: state.context ? { ...state.context } : null
  };
  const assistantMessage = { role: 'assistant', content: '', reasoning: '' };

  state.messages.push(userMessage);
  const apiMessages = buildApiMessages(state.messages.slice());
  state.messages.push(assistantMessage);

  inputEl.value = '';
  autoResizeInput();
  state.context = null;
  renderContextBar();

  updateEmptyState();
  messagesEl.appendChild(createMessageElement(userMessage));
  const handles = appendAssistantMessage(assistantMessage);
  scrollToBottom(true);

  state.abortController = new AbortController();
  setStreamingUi(true);

  const painter = createStreamPainter(handles, assistantMessage);

  try {
    for await (const event of streamChat({
      apiKey: state.apiKey,
      baseUrl: state.baseUrl,
      model: state.model,
      messages: apiMessages,
      thinking: state.thinking,
      effort: state.effort,
      signal: state.abortController.signal
    })) {
      if (event.type === 'reasoning') {
        assistantMessage.reasoning += event.text;
      } else if (event.type === 'content') {
        assistantMessage.content += event.text;
      }
      painter.schedule();
    }

    if (!assistantMessage.content && !assistantMessage.reasoning) {
      assistantMessage.content = '（模型没有返回内容）';
    } else if (!assistantMessage.content) {
      assistantMessage.content = '（模型只返回了思考过程，没有正文）';
    }
  } catch (error) {
    if (error?.name === 'AbortError') {
      if (!assistantMessage.content && !assistantMessage.reasoning) {
        assistantMessage.content = '（已停止）';
      } else if (!assistantMessage.content) {
        assistantMessage.content = '（已停止，只返回了思考过程）';
      }
    } else {
      const message = error?.message || String(error);
      assistantMessage.content = assistantMessage.content
        ? `${assistantMessage.content}\n\n⚠️ ${message}`
        : `⚠️ ${message}`;
    }
  } finally {
    painter.cancel();
    state.abortController = null;
    setStreamingUi(false);
    finalizeAssistantMessage(handles, assistantMessage);
    scheduleScroll();
    await persistConversation();
    inputEl.focus();
  }
}

function stopStreaming() {
  if (state.abortController) {
    state.abortController.abort();
  }
}

function renderContextBar() {
  contextBarEl.innerHTML = '';
  if (!state.context) {
    contextBarEl.classList.add('hidden');
    return;
  }

  contextBarEl.classList.remove('hidden');
  const chip = document.createElement('div');
  chip.className = 'context-chip';

  const text = document.createElement('span');
  text.className = 'context-text';
  const label = state.context.type === 'selection' ? '选区' : '整页';
  text.textContent = `${label} · ${state.context.title || state.context.url || '当前页面'}（${formatNumber((state.context.text || '').length)} 字）`;
  text.title = state.context.url || '';

  const removeBtn = document.createElement('button');
  removeBtn.type = 'button';
  removeBtn.className = 'context-remove';
  removeBtn.textContent = '移除';
  removeBtn.title = '移除已读取的上下文';
  removeBtn.addEventListener('click', () => {
    state.context = null;
    renderContextBar();
  });

  chip.append(text, removeBtn);
  contextBarEl.appendChild(chip);
}

async function getActiveTab() {
  let tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tabs.length) {
    tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  }
  return tabs[0] || null;
}

async function refreshActiveTab() {
  try {
    const tab = await getActiveTab();
    state.activeTabId = tab?.id ?? null;
    const title = tab?.title || '';
    pageLabelEl.textContent = title ? truncateText(title, 34) : '未连接页面';
    pageLabelEl.title = tab?.url || '';
  } catch (error) {
    console.warn('[DeepSeek] Failed to query active tab', error);
    pageLabelEl.textContent = '未连接页面';
  }
}

async function askTab(tab, message) {
  const send = () => chrome.tabs.sendMessage(tab.id, message);
  try {
    return await send();
  } catch (firstError) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['content.js']
      });
      return await send();
    } catch (secondError) {
      throw new Error('无法读取当前页面。浏览器内置页面、扩展商店页面和内置 PDF 阅读器通常不允许扩展读取，请换一个普通网页试试。');
    }
  }
}

async function attachContext(type) {
  const tab = await getActiveTab();
  if (!tab || tab.id == null) {
    toast('没有找到当前标签页');
    return;
  }

  setStatus('读取中…');
  try {
    const response = await askTab(tab, {
      type: type === 'selection' ? 'DEEPSEEK_GET_SELECTION' : 'DEEPSEEK_GET_PAGE'
    });
    if (!response?.ok) throw new Error(response?.error || '读取失败');

    const text = String(response.text || '').trim();
    if (!text) {
      toast(type === 'selection' ? '没有读到选中的文字，请先在页面上选中一段内容' : '这个页面没有可读的正文');
      return;
    }

    const clipped = text.length > MAX_CONTEXT_CHARS
      ? { text: `${text.slice(0, MAX_CONTEXT_CHARS)}…`, truncated: true }
      : { text, truncated: Boolean(response.truncated) };

    state.context = {
      type,
      title: response.title || tab.title || '',
      url: response.url || tab.url || '',
      text: clipped.text,
      truncated: clipped.truncated,
      tabId: tab.id
    };
    renderContextBar();
    toast(type === 'selection'
      ? `已附加选区（${formatNumber(text.length)} 字）`
      : `已附加整页内容（${formatNumber(text.length)} 字）`);
  } catch (error) {
    toast(error?.message || '读取失败');
  } finally {
    setStatus('');
  }
}

function openSettings() {
  apiKeyInputEl.value = state.apiKey;
  baseUrlInputEl.value = state.baseUrl === DEFAULT_BASE_URL ? '' : state.baseUrl;
  settingsModalEl.classList.remove('hidden');
  apiKeyInputEl.focus();
}

function closeSettings() {
  settingsModalEl.classList.add('hidden');
}

async function saveSettings() {
  const key = apiKeyInputEl.value.trim();
  const rawBaseUrl = baseUrlInputEl.value.trim();
  const baseUrl = rawBaseUrl || DEFAULT_BASE_URL;
  if (!/^https?:\/\//i.test(baseUrl)) {
    toast('API 地址需要以 http:// 或 https:// 开头');
    return;
  }

  state.apiKey = key;
  state.baseUrl = baseUrl.replace(/\/+$/, '');
  await writeStorage({
    [STORAGE.apiKey]: state.apiKey,
    [STORAGE.baseUrl]: state.baseUrl
  });
  closeSettings();
  toast(key ? '已保存' : '已保存（尚未填写 API Key）');
}

async function newChat() {
  if (state.streaming) {
    toast('请先停止当前回答');
    return;
  }
  if (state.messages.length && !window.confirm('清空当前对话？')) return;

  state.messages = [];
  state.context = null;
  renderContextBar();
  renderConversation();
  await writeStorage({ [STORAGE.conversation]: [] });
  inputEl.focus();
}

function autoResizeInput() {
  inputEl.style.height = 'auto';
  inputEl.style.height = `${Math.min(inputEl.scrollHeight, 160)}px`;
}

function registerTabListeners() {
  chrome.tabs.onActivated.addListener(async () => {
    await refreshActiveTab();
    if (state.context && state.context.tabId !== state.activeTabId) {
      state.context = null;
      renderContextBar();
    }
  });

  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (tabId !== state.activeTabId) return;
    if (changeInfo.status === 'loading' && state.context && state.context.tabId === tabId) {
      state.context = null;
      renderContextBar();
    }
    if (changeInfo.title || changeInfo.status === 'complete') {
      refreshActiveTab();
    }
  });
}

function bindEvents() {
  $('settingsBtn').addEventListener('click', openSettings);
  $('newChatBtn').addEventListener('click', () => { newChat(); });
  sendBtnEl.addEventListener('click', () => { handleSend(); });
  stopBtnEl.addEventListener('click', stopStreaming);
  $('readSelectionBtn').addEventListener('click', () => { attachContext('selection'); });
  $('readPageBtn').addEventListener('click', () => { attachContext('page'); });

  inputEl.addEventListener('input', autoResizeInput);
  inputEl.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    if (event.shiftKey || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    handleSend();
  });

  modelSelectEl.addEventListener('change', () => {
    state.model = modelSelectEl.value;
    writeStorage({ [STORAGE.model]: state.model });
  });

  thinkingToggleEl.addEventListener('change', () => {
    state.thinking = thinkingToggleEl.checked;
    effortSelectEl.disabled = !state.thinking;
    writeStorage({ [STORAGE.thinking]: state.thinking });
  });

  effortSelectEl.addEventListener('change', () => {
    state.effort = effortSelectEl.value;
    writeStorage({ [STORAGE.effort]: state.effort });
  });

  $('settingsSaveBtn').addEventListener('click', () => { saveSettings(); });
  $('settingsCancelBtn').addEventListener('click', closeSettings);
  settingsModalEl.addEventListener('click', (event) => {
    if (event.target === settingsModalEl) closeSettings();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !settingsModalEl.classList.contains('hidden')) {
      closeSettings();
    }
  });
  baseUrlInputEl.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      saveSettings();
    }
  });
  apiKeyInputEl.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      saveSettings();
    }
  });
}

async function init() {
  populateSelects();
  bindEvents();
  await loadSettings();
  await loadConversation();
  applySettingsToUi();
  renderConversation();
  renderContextBar();
  await refreshActiveTab();
  registerTabListeners();
  autoResizeInput();
  inputEl.focus();

  if (!state.apiKey) {
    openSettings();
    toast('先填写 DeepSeek API Key');
  }
}

init().catch((error) => {
  console.error('[DeepSeek] Initialization failed', error);
  toast(`初始化失败：${error?.message || error}`);
});
