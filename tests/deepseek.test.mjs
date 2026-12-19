import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildApiMessages,
  createSseParser,
  streamChat,
  SYSTEM_PROMPT
} from '../lib/deepseek.js';

function sseResponse(events, chunkSize = 11) {
  const text = events
    .map((event) => `data: ${typeof event === 'string' ? event : JSON.stringify(event)}\n\n`)
    .join('');
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (let index = 0; index < text.length; index += chunkSize) {
        controller.enqueue(encoder.encode(text.slice(index, index + chunkSize)));
      }
      controller.close();
    }
  });
  return new Response(stream, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' }
  });
}

test('SSE parser handles chunks split mid-line and multiple events', () => {
  const payloads = [];
  const parser = createSseParser((payload) => payloads.push(payload));

  parser.push('data: {"choices":[{"delta":{"content":"你');
  parser.push('好"}}]}\n\nda');
  parser.push('ta: [DONE]\n\n');
  parser.flush();

  assert.deepEqual(payloads, [
    '{"choices":[{"delta":{"content":"你好"}}]}',
    '[DONE]'
  ]);
});

test('buildApiMessages prepends context only for user messages', () => {
  const messages = [
    { role: 'user', content: '总结一下', context: { type: 'page', title: '示例', url: 'https://example.com', text: '正文内容' } },
    { role: 'assistant', content: '这是总结' },
    { role: 'user', content: '再简短点' }
  ];

  const result = buildApiMessages(messages);

  assert.equal(result.length, 4);
  assert.equal(result[0].role, 'system');
  assert.equal(result[0].content, SYSTEM_PROMPT);
  assert.match(result[1].content, /【当前网页内容】/);
  assert.match(result[1].content, /标题：示例/);
  assert.match(result[1].content, /正文内容/);
  assert.match(result[1].content, /用户的问题：总结一下/);
  assert.equal(result[2].content, '这是总结');
  assert.equal(result[3].content, '再简短点');
});

test('buildApiMessages drops empty assistant placeholders', () => {
  const result = buildApiMessages([
    { role: 'user', content: '你好' },
    { role: 'assistant', content: '   ' }
  ]);
  assert.equal(result.length, 2);
  assert.equal(result[1].role, 'user');
});

test('streamChat streams reasoning and content with thinking options', async () => {
  let captured;
  const fetchImpl = async (url, init) => {
    captured = { url, init };
    return sseResponse([
      { choices: [{ delta: { reasoning_content: '先想一想' } }] },
      { choices: [{ delta: { content: '你好' } }] },
      { choices: [{ delta: { content: '！' }, finish_reason: 'stop' }] },
      '[DONE]'
    ]);
  };

  const events = [];
  for await (const event of streamChat({
    apiKey: 'sk-test',
    messages: [{ role: 'user', content: 'hi' }],
    thinking: true,
    effort: 'max',
    fetchImpl
  })) {
    events.push(event);
  }

  assert.equal(captured.url, 'https://api.deepseek.com/chat/completions');
  assert.equal(captured.init.method, 'POST');
  assert.equal(captured.init.headers.Authorization, 'Bearer sk-test');

  const body = JSON.parse(captured.init.body);
  assert.equal(body.model, 'deepseek-flash');
  assert.equal(body.stream, true);
  assert.deepEqual(body.thinking, { type: 'enabled' });
  assert.equal(body.reasoning_effort, 'max');

  assert.deepEqual(events, [
    { type: 'reasoning', text: '先想一想' },
    { type: 'content', text: '你好' },
    { type: 'content', text: '！' },
    { type: 'finish', reason: 'stop' }
  ]);
});

test('streamChat disables thinking and omits reasoning_effort when off', async () => {
  let capturedBody;
  const fetchImpl = async (url, init) => {
    capturedBody = JSON.parse(init.body);
    return sseResponse([{ choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] }, '[DONE]']);
  };

  const events = [];
  for await (const event of streamChat({
    apiKey: 'sk-test',
    baseUrl: 'https://proxy.example.com/v1/',
    messages: [{ role: 'user', content: 'hi' }],
    thinking: false,
    fetchImpl
  })) {
    events.push(event);
  }

  assert.deepEqual(capturedBody.thinking, { type: 'disabled' });
  assert.equal('reasoning_effort' in capturedBody, false);
  assert.equal(events[0].text, 'ok');
});

test('streamChat surfaces API error messages', async () => {
  const fetchImpl = async () => new Response(
    JSON.stringify({ error: { message: 'Authentication Fails' } }),
    { status: 401, headers: { 'content-type': 'application/json' } }
  );

  await assert.rejects(
    async () => {
      for await (const _event of streamChat({
        apiKey: 'bad',
        messages: [{ role: 'user', content: 'hi' }],
        fetchImpl
      })) {
        // consume
      }
    },
    /HTTP 401.*Authentication Fails/
  );
});
