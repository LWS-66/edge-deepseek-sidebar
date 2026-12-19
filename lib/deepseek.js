export const MODELS = [
  { id: 'deepseek-flash', label: 'V4.1 Flash（推荐）' },
  { id: 'deepseek-v4-pro', label: 'V4 Pro' }
];

export const EFFORTS = [
  { id: 'low', label: '低' },
  { id: 'high', label: '高（默认）' },
  { id: 'max', label: '最大' }
];

export const DEFAULT_BASE_URL = 'https://api.deepseek.com';

export const SYSTEM_PROMPT = [
  '你是 DeepSeek，运行在 Microsoft Edge 浏览器侧边栏里的 AI 助手。',
  '用户可能会附加当前网页正文或选中的网页文字作为上下文。',
  '回答要准确、简洁；不确定的内容要明说，不要编造。',
  '使用与用户提问相同的语言回答。涉及代码时使用 Markdown 代码块，并给出必要说明。',
  '如果提供了网页上下文，请优先依据上下文回答，并在相关处指出依据来自网页。'
].join('\n');

export function normalizeBaseUrl(baseUrl) {
  const value = String(baseUrl || '').trim() || DEFAULT_BASE_URL;
  return value.replace(/\/+$/, '');
}

/**
 * Incremental Server-Sent Events parser used for DeepSeek streaming responses.
 */
export function createSseParser(onEvent) {
  let buffer = '';
  let dataLines = [];

  const dispatch = () => {
    if (!dataLines.length) return;
    const payload = dataLines.join('\n');
    dataLines = [];
    onEvent(payload);
  };

  const processLine = (line) => {
    if (line === '') {
      dispatch();
      return;
    }
    if (line.startsWith(':')) return;
    if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).replace(/^ /, ''));
    }
  };

  return {
    push(chunk) {
      buffer += chunk;
      let newlineIndex;
      while ((newlineIndex = buffer.indexOf('\n')) >= 0) {
        let line = buffer.slice(0, newlineIndex);
        buffer = buffer.slice(newlineIndex + 1);
        if (line.endsWith('\r')) line = line.slice(0, -1);
        processLine(line);
      }
    },
    flush() {
      if (buffer.length) {
        processLine(buffer.replace(/\r$/, ''));
        buffer = '';
      }
      dispatch();
    }
  };
}

export function buildContextBlock(context) {
  if (!context || !context.text) return '';
  const isSelection = context.type === 'selection';
  const lines = [isSelection ? '【用户选中的网页内容】' : '【当前网页内容】'];
  if (context.title) lines.push(`标题：${context.title}`);
  if (context.url) lines.push(`网址：${context.url}`);
  if (context.truncated) lines.push('（内容过长，已截断）');
  lines.push('---');
  lines.push(context.text);
  lines.push('---');
  return lines.join('\n');
}

export function buildApiMessages(messages) {
  const apiMessages = [{ role: 'system', content: SYSTEM_PROMPT }];
  for (const message of messages || []) {
    if (!message) continue;
    if (message.role === 'user') {
      const question = String(message.content ?? '').trim();
      if (!question) continue;
      const contextBlock = buildContextBlock(message.context);
      apiMessages.push({
        role: 'user',
        content: contextBlock ? `${contextBlock}\n\n用户的问题：${question}` : question
      });
    } else if (message.role === 'assistant') {
      const content = String(message.content ?? '');
      if (!content.trim()) continue;
      apiMessages.push({ role: 'assistant', content });
    }
  }
  return apiMessages;
}

async function readErrorDetail(response) {
  let raw = '';
  try {
    raw = await response.text();
  } catch {
    return '';
  }
  if (!raw) return '';
  try {
    const parsed = JSON.parse(raw);
    return String(parsed?.error?.message || parsed?.message || raw);
  } catch {
    return raw;
  }
}

/**
 * Stream chat completions from DeepSeek's OpenAI-compatible endpoint.
 * Yields { type: 'reasoning' | 'content', text } and { type: 'finish', reason }.
 */
export async function* streamChat({
  apiKey,
  baseUrl = DEFAULT_BASE_URL,
  model = 'deepseek-flash',
  messages,
  thinking = true,
  effort = 'high',
  signal,
  fetchImpl = fetch
}) {
  const url = `${normalizeBaseUrl(baseUrl)}/chat/completions`;
  const body = {
    model,
    messages,
    stream: true
  };
  if (thinking) {
    body.thinking = { type: 'enabled' };
    if (effort) body.reasoning_effort = effort;
  } else {
    body.thinking = { type: 'disabled' };
  }

  let response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify(body),
      signal
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new Error(`无法连接 DeepSeek API：${error?.message || error}`);
  }

  if (!response.ok) {
    const detail = await readErrorDetail(response);
    throw new Error(
      `DeepSeek API 请求失败（HTTP ${response.status}）${detail ? `：${detail.slice(0, 300)}` : ''}`
    );
  }

  const events = [];
  let finished = false;

  const parser = createSseParser((payload) => {
    if (payload === '[DONE]') {
      finished = true;
      return;
    }
    let parsed;
    try {
      parsed = JSON.parse(payload);
    } catch {
      return;
    }
    const choice = parsed?.choices?.[0];
    if (!choice) return;
    const delta = choice.delta || {};
    if (typeof delta.reasoning_content === 'string' && delta.reasoning_content) {
      events.push({ type: 'reasoning', text: delta.reasoning_content });
    }
    if (typeof delta.content === 'string' && delta.content) {
      events.push({ type: 'content', text: delta.content });
    }
    if (choice.finish_reason) {
      events.push({ type: 'finish', reason: choice.finish_reason });
    }
  });

  if (!response.body) {
    parser.push(await response.text());
    parser.flush();
    while (events.length) yield events.shift();
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      parser.push(decoder.decode(value, { stream: true }));
      while (events.length) yield events.shift();
      if (finished) break;
    }
    parser.push(decoder.decode());
    parser.flush();
    while (events.length) yield events.shift();
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Ignore cancellation failures.
    }
  }
}
