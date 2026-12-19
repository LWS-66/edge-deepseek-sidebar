export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => {
    switch (character) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

function renderInline(text) {
  const parts = text.split(/(`[^`\n]+`)/g);
  return parts
    .map((part) => {
      if (/^`[^`\n]+`$/.test(part)) {
        return `<code>${escapeHtml(part.slice(1, -1))}</code>`;
      }
      let html = escapeHtml(part);
      html = html.replace(
        /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g,
        (match, label, url) =>
          `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`
      );
      html = html.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
      return html;
    })
    .join('');
}

function renderCodeBlock(code, language) {
  const languageClass = language
    ? ` class="language-${escapeHtml(language.replace(/[^\w+-]/g, ''))}"`
    : '';
  return `<pre><code${languageClass}>${escapeHtml(code)}</code></pre>`;
}

/**
 * Minimal, dependency-free Markdown renderer. Input is escaped first, so the
 * output is safe to assign with innerHTML.
 */
export function renderMarkdown(source) {
  if (!source) return '';
  const text = String(source).replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const html = [];
  let paragraph = [];
  let listType = null;
  let listItems = [];
  let inCode = false;
  let codeLanguage = '';
  let codeLines = [];

  const flushParagraph = () => {
    if (!paragraph.length) return;
    html.push(`<p>${paragraph.join('<br>')}</p>`);
    paragraph = [];
  };

  const flushList = () => {
    if (!listType) return;
    html.push(`<${listType}>${listItems.join('')}</${listType}>`);
    listType = null;
    listItems = [];
  };

  const closeCode = () => {
    html.push(renderCodeBlock(codeLines.join('\n'), codeLanguage));
    inCode = false;
    codeLanguage = '';
    codeLines = [];
  };

  for (const line of lines) {
    if (inCode) {
      if (/^\s*```/.test(line)) {
        closeCode();
      } else {
        codeLines.push(line);
      }
      continue;
    }

    const fence = line.match(/^\s*```(.*)$/);
    if (fence) {
      flushParagraph();
      flushList();
      inCode = true;
      codeLanguage = fence[1].trim();
      codeLines = [];
      continue;
    }

    if (!line.trim()) {
      flushParagraph();
      flushList();
      continue;
    }

    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      flushParagraph();
      flushList();
      const level = heading[1].length;
      html.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
      continue;
    }

    const bullet = line.match(/^\s*[-*+]\s+(.+)$/);
    if (bullet) {
      flushParagraph();
      if (listType !== 'ul') flushList();
      listType = 'ul';
      listItems.push(`<li>${renderInline(bullet[1])}</li>`);
      continue;
    }

    const ordered = line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (ordered) {
      flushParagraph();
      if (listType !== 'ol') flushList();
      listType = 'ol';
      listItems.push(`<li>${renderInline(ordered[1])}</li>`);
      continue;
    }

    flushList();
    paragraph.push(renderInline(line));
  }

  if (inCode) closeCode();
  flushParagraph();
  flushList();

  return html.join('\n');
}
