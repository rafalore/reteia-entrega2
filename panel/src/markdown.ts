/**
 * markdown.ts - Lightweight Markdown-to-HTML renderer for documentation.
 *
 * This module converts panel guide markdown into sanitized HTML suitable for
 * the help/docs UI. It handles standard inline/block elements plus callouts
 * and tables, operating on pre-escaped text to avoid HTML injection.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

// Simple Markdown-to-HTML converter for internal docs.
// Supports headings, paragraphs, lists, links, code, bold, italic, blockquotes,
// horizontal rules, tables and callouts (INFO/TIP/WARNING/IMPORTANT, with
// NOTE as INFO alias and EXAMPLE as TIP alias).

/**
 * CALLOUT_TITLES - Default titles for documentation callout boxes.
 */
const CALLOUT_TITLES: Record<string, string> = {
  info: 'ℹ️ Info',
  tip: '💡 Tip',
  warning: '⚠️ Advertencia',
  important: '🔔 Importante',
};

/**
 * CALLOUT_ALIASES - Alternate callout keywords mapped to their canonical
 * type so existing docs using NOTE/EXAMPLE keep rendering with a known style.
 */
const CALLOUT_ALIASES: Record<string, string> = {
  note: 'info',
  example: 'tip',
};

/**
 * HLJS_LANGUAGES - Language identifiers supported by the vendored
 * highlight.js build. Blocks with an unknown language keep a plain <pre><code>.
 */
const HLJS_LANGUAGES = new Set([
  'bash', 'c', 'cpp', 'csharp', 'css', 'diff', 'go', 'graphql', 'ini', 'java',
  'javascript', 'js', 'jsx', 'json', 'kotlin', 'lua', 'makefile', 'markdown',
  'md', 'nginx', 'php', 'php-template', 'plaintext', 'txt', 'python', 'py',
  'pytorch', 'r', 'ruby', 'rb', 'rust', 'scss', 'shell', 'sh', 'sql',
  'swift', 'typescript', 'ts', 'tsx', 'xml', 'html', 'vue', 'yaml', 'yml',
]);

/**
 * markdownToHtml - Convert a markdown string to sanitized HTML.
 * @param md - Raw markdown source.
 * @returns HTML string safe for direct DOM insertion.
 */
export function markdownToHtml(md: string): string {
  return markdownToHtmlInternal(md, true);
}

/**
 * markdownToHtmlInternal - Core markdown renderer with optional callout processing.
 * @param md - Raw markdown source.
 * @param processCallouts - Whether to render blockquote-style callouts.
 * @returns Rendered HTML string.
 */
function markdownToHtmlInternal(md: string, processCallouts: boolean): string {
  let html = md
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  // Callouts must run on escaped text but before inline formatting so that
  // markdown inside the callout body is processed by the recursive call.
  if (processCallouts) {
    html = renderCallouts(html);
  }

  // Code blocks with optional language. `mermaid` blocks become diagram
  // containers; known languages get hljs classes for client-side highlighting.
  html = html.replace(/```([a-zA-Z0-9_-]*)[ \t]*\n?([\s\S]*?)```/g, (_, lang, code) => {
    const body = code.replace(/^\n|\n$/g, '');
    const language = String(lang || '').toLowerCase();
    if (language === 'mermaid') {
      return `<div class="mermaid">${body}</div>`;
    }
    const cls = language && HLJS_LANGUAGES.has(language) ? ` class="hljs language-${escapeHtml(language)}"` : '';
    return `<pre><code${cls}>${body}</code></pre>`;
  });

  // Inline code
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');

  // Headings
  html = html.replace(/^###### (.*$)/gim, '<h6>$1</h6>');
  html = html.replace(/^##### (.*$)/gim, '<h5>$1</h5>');
  html = html.replace(/^#### (.*$)/gim, '<h4>$1</h4>');
  html = html.replace(/^### (.*$)/gim, '<h3>$1</h3>');
  html = html.replace(/^## (.*$)/gim, '<h2>$1</h2>');
  html = html.replace(/^# (.*$)/gim, '<h1>$1</h1>');

  // Bold and italic
  html = html.replace(/\*\*\*(.*?)\*\*\*/g, '<strong><em>$1</em></strong>');
  html = html.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\*(.*?)\*/g, '<em>$1</em>');

  // Blockquotes
  html = html.replace(/^&gt; (.*$)/gim, '<blockquote>$1</blockquote>');

  // Horizontal rules
  html = html.replace(/^---$/gim, '<hr>');

  // Images ![alt](url)
  html = html.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" class="doc-image" loading="lazy">');

  // Links [text](url)
  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');

  // Unordered lists
  html = html.replace(/^(\s*)[-*+] (.*$)/gim, (_, indent, text) => {
    const depth = Math.floor(indent.length / 2);
    return `${'<ul>'.repeat(depth + 1)}<li>${text}</li>${'</ul>'.repeat(depth + 1)}`;
  });

  // Ordered lists
  html = html.replace(/^(\s*)\d+\. (.*$)/gim, (_, indent, text) => {
    const depth = Math.floor(indent.length / 2);
    return `${'<ol>'.repeat(depth + 1)}<li>${text}</li>${'</ol>'.repeat(depth + 1)}`;
  });

  // Tables
  html = renderTables(html);

  // Paragraphs (split by blank lines, skip blocks)
  const blocks = html.split(/\n\n+/);
  const wrapped = blocks.map((block) => {
    const trimmed = block.trim();
    if (!trimmed) return '';
    if (
      trimmed.startsWith('<h') ||
      trimmed.startsWith('<pre') ||
      trimmed.startsWith('<ul') ||
      trimmed.startsWith('<ol') ||
      trimmed.startsWith('<blockquote') ||
      trimmed.startsWith('<hr') ||
      trimmed.startsWith('<div class="callout')
    ) {
      return trimmed;
    }
    return `<p>${trimmed.replace(/\n/g, '<br>')}</p>`;
  });

  return wrapped.join('\n');
}

/**
 * renderCallouts - Parse blockquote callout syntax into styled divs.
 * @param html - HTML-escaped markdown text.
 * @returns Text with callout blocks replaced by markup.
 */
function renderCallouts(html: string): string {
  const lines = html.split('\n');
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const match = lines[i].match(/^&gt; \[!(INFO|TIP|WARNING|IMPORTANT|NOTE|EXAMPLE)\]\s*(.*)$/i);
    if (!match) {
      out.push(lines[i]);
      i++;
      continue;
    }

    const keyword = match[1].toLowerCase();
    const type = CALLOUT_ALIASES[keyword] || keyword;
    const title = match[2].trim() || CALLOUT_TITLES[type];
    const contentLines: string[] = [];
    i++;

    while (i < lines.length && lines[i].startsWith('&gt; ')) {
      contentLines.push(unescapeHtml(lines[i].slice(5)));
      i++;
    }

    const contentHtml = markdownToHtmlInternal(contentLines.join('\n'), false);
    out.push(`<div class="callout callout-${type}"><strong class="callout-title">${escapeHtml(title)}</strong>${contentHtml}</div>`);
  }

  return out.join('\n');
}

/**
 * escapeHtml - Escape HTML special characters for attribute values.
 * @param text - Plain text input.
 * @returns Escaped string.
 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * unescapeHtml - Reverse the initial HTML escaping so markdown inside callouts is processed.
 * @param text - HTML-escaped input.
 * @returns Unescaped string.
 */
function unescapeHtml(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

/**
 * renderTables - Convert markdown table blocks into HTML tables.
 * @param html - HTML-escaped markdown text.
 * @returns Text with table blocks replaced by markup.
 */
function renderTables(html: string): string {
  // Split by blank lines and detect table blocks (every non-empty line starts with |)
  const blocks = html.split(/\n\n+/);
  const out = blocks.map((block) => {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    if (lines.length < 2 || !lines.every((l) => l.trim().startsWith('|'))) {
      return block;
    }
    const separator = lines[1].trim();
    if (!/^\|([\s]*:?-+:?[\s]*\|)+$/.test(separator)) {
      return block;
    }
    const headerCells = parseTableRow(lines[0]);
    const bodyRows = lines.slice(2).map(parseTableRow);
    const headerHtml = `<tr>${headerCells.map((c) => `<th>${c}</th>`).join('')}</tr>`;
    const bodyHtml = bodyRows
      .map((cells) => `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`)
      .join('');
    return `<div class="table-wrapper"><table class="doc-table"><thead>${headerHtml}</thead><tbody>${bodyHtml}</tbody></table></div>`;
  });
  return out.join('\n\n');
}

/**
 * parseTableRow - Split a markdown table row into trimmed cell values.
 * @param line - Single markdown table row.
 * @returns Array of cell strings.
 */
function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}
