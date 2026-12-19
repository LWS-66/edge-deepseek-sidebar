(() => {
  const MAX_PAGE_CHARS = 20000;

  const SKIP_TAGS = new Set([
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'CANVAS', 'IFRAME', 'NAV', 'HEADER',
    'FOOTER', 'ASIDE', 'FORM', 'BUTTON', 'SELECT', 'TEXTAREA', 'TEMPLATE',
    'VIDEO', 'AUDIO', 'OBJECT', 'EMBED', 'DIALOG'
  ]);

  const SKIP_ROLES = new Set([
    'navigation', 'banner', 'contentinfo', 'complementary', 'search', 'menu',
    'menubar', 'toolbar', 'dialog'
  ]);

  const BLOCK_TAGS = new Set([
    'ADDRESS', 'ARTICLE', 'BLOCKQUOTE', 'DD', 'DIV', 'DL', 'DT', 'FIELDSET',
    'FIGCAPTION', 'FIGURE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HR', 'LI',
    'MAIN', 'OL', 'P', 'PRE', 'SECTION', 'TABLE', 'TR', 'UL'
  ]);

  function cleanText(value) {
    return String(value || '')
      .replace(/\u00a0/g, ' ')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n[ \t]+/g, '\n')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function truncate(text) {
    if (text.length <= MAX_PAGE_CHARS) return { text, truncated: false };
    return {
      text: `${text.slice(0, MAX_PAGE_CHARS)}\n…（内容过长，已截断）`,
      truncated: true
    };
  }

  function shouldSkip(element) {
    if (SKIP_TAGS.has(element.tagName)) return true;
    if (element.hidden) return true;
    if (element.getAttribute('aria-hidden') === 'true') return true;
    if (element.style && element.style.display === 'none') return true;
    const role = element.getAttribute('role');
    if (role && SKIP_ROLES.has(role.toLowerCase())) return true;
    return false;
  }

  function extractReadableText() {
    if (!document.body) return '';
    const parts = [];

    const walk = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        parts.push(node.nodeValue || '');
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;

      const element = node;
      if (shouldSkip(element)) return;

      const tag = element.tagName;
      if (tag === 'BR') {
        parts.push('\n');
        return;
      }
      if (tag === 'IMG') {
        const alt = element.getAttribute('alt');
        if (alt) parts.push(` [图片：${alt}] `);
        return;
      }

      const isBlock = BLOCK_TAGS.has(tag);
      if (isBlock) parts.push('\n');

      for (const child of element.childNodes) walk(child);

      if (tag === 'TD' || tag === 'TH') parts.push('\t');
      if (isBlock) parts.push('\n');
    };

    walk(document.body);
    return cleanText(parts.join(''));
  }

  function extractSelection() {
    const selection = window.getSelection();
    return cleanText(selection ? selection.toString() : '');
  }

  function respond(payload) {
    const truncated = truncate(cleanText(payload.text));
    return {
      ok: true,
      title: payload.title,
      url: payload.url,
      text: truncated.text,
      truncated: truncated.truncated
    };
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || typeof message !== 'object') return;
    try {
      if (message.type === 'DEEPSEEK_GET_SELECTION') {
        sendResponse(respond({
          text: extractSelection(),
          title: document.title,
          url: location.href
        }));
      } else if (message.type === 'DEEPSEEK_GET_PAGE') {
        sendResponse(respond({
          text: extractReadableText(),
          title: document.title,
          url: location.href
        }));
      }
    } catch (error) {
      sendResponse({ ok: false, error: error?.message || String(error) });
    }
  });
})();
