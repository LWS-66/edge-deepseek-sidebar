import test from 'node:test';
import assert from 'node:assert/strict';

import { renderMarkdown, escapeHtml } from '../lib/markdown.js';

test('escapeHtml escapes the five HTML-sensitive characters', () => {
  assert.equal(escapeHtml('<a href="x">&\'</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
});

test('raw HTML and scripts are never emitted', () => {
  const html = renderMarkdown('<script>alert(1)</script> and <img src=x onerror=alert(2)>');
  assert.equal(html.includes('<script'), false);
  assert.equal(html.includes('<img'), false);
  assert.match(html, /&lt;script&gt;/);
});

test('renders paragraphs, bold and inline code', () => {
  const html = renderMarkdown('第一行\n第二行\n\n**加粗** 和 `**不加粗**`');
  assert.equal(
    html,
    '<p>第一行<br>第二行</p>\n<p><strong>加粗</strong> 和 <code>**不加粗**</code></p>'
  );
});

test('renders fenced code blocks with language and escapes content', () => {
  const html = renderMarkdown('看代码：\n\n```js\nconst a = 1 < 2;\n```\n\n结束');
  assert.match(html, /<pre><code class="language-js">const a = 1 &lt; 2;<\/code><\/pre>/);
  assert.match(html, /<p>看代码：<\/p>/);
  assert.match(html, /<p>结束<\/p>/);
});

test('renders unordered and ordered lists', () => {
  assert.equal(renderMarkdown('- a\n- b'), '<ul><li>a</li><li>b</li></ul>');
  assert.equal(renderMarkdown('1. one\n2. two'), '<ol><li>one</li><li>two</li></ol>');
});

test('renders only http(s) links', () => {
  const safe = renderMarkdown('[示例](https://example.com/a?b=1)');
  assert.match(safe, /<a href="https:\/\/example\.com\/a\?b=1" target="_blank" rel="noopener noreferrer">示例<\/a>/);

  const unsafe = renderMarkdown('[x](javascript:alert(1))');
  assert.equal(unsafe.includes('href="javascript'), false);
});

test('renders headings', () => {
  assert.equal(renderMarkdown('## 标题'), '<h2>标题</h2>');
});

test('unclosed code fence still renders as code at the end', () => {
  const html = renderMarkdown('```\nlet x = 1;');
  assert.match(html, /<pre><code>let x = 1;<\/code><\/pre>/);
});
