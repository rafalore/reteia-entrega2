/**
 * Utilidades para manejar contenido HTML enriquecido del editor WYSIWYG.
 * No depende de librerías externas para mantener el bundle ligero.
 */

const ALLOWED_TAGS = [
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'span',
  'a',
  'h1',
  'h2',
  'h3',
  'ul',
  'ol',
  'li',
  'blockquote',
  'div',
];

const ALLOWED_ATTRS: Record<string, string[]> = {
  '*': ['style'],
  a: ['href', 'target'],
};

const ALLOWED_STYLES = ['color', 'font-size', 'text-align'];

const BLOCK_TAGS = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'canvas',
  'dd',
  'div',
  'dl',
  'dt',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'li',
  'main',
  'nav',
  'noscript',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'tfoot',
  'ul',
  'video',
]);

function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function isSafeHref(href: string): boolean {
  const trimmed = href.trim().toLowerCase();
  if (!trimmed) return false;
  if (trimmed.startsWith('javascript:')) return false;
  if (trimmed.startsWith('data:')) return false;
  if (trimmed.startsWith('vbscript:')) return false;
  return true;
}

function normalizeHref(href: string): string {
  const trimmed = href.trim();
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('http://') || lower.startsWith('https://') || lower.startsWith('mailto:')) {
    return trimmed;
  }
  if (trimmed.startsWith('#') || trimmed.startsWith('/')) {
    return trimmed;
  }
  return '#';
}

function sanitizeStyleValue(value: string): string {
  // Rechaza valores que puedan introducir CSS dinámico o URLs.
  const lower = value.toLowerCase();
  if (lower.includes('url(') || lower.includes('expression(') || lower.includes('javascript:')) {
    return '';
  }
  if (/[{}]/.test(value)) return '';
  return value.trim();
}

function filterStyleAttribute(raw: string): string {
  const declarations: string[] = [];
  for (const part of raw.split(';')) {
    const colonIndex = part.indexOf(':');
    if (colonIndex === -1) continue;
    const property = part.slice(0, colonIndex).trim().toLowerCase();
    const value = part.slice(colonIndex + 1);
    if (!ALLOWED_STYLES.includes(property)) continue;
    const safeValue = sanitizeStyleValue(value);
    if (safeValue === '') continue;
    declarations.push(`${property}: ${safeValue}`);
  }
  return declarations.join('; ');
}

function filterAttributes(tag: string, attrs: string): string {
  const allowed = ALLOWED_ATTRS[tag] || [];
  const parts: string[] = [];

  // Regex para atributos simples name="value" | name='value' | name=value
  const attrRegex = /(\w[-\w]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  for (const match of attrs.matchAll(attrRegex)) {
    const name = match[1].toLowerCase();
    const value = match[2] ?? match[3] ?? match[4] ?? '';

    if (name.startsWith('on')) continue;
    if (!allowed.includes(name) && !ALLOWED_ATTRS['*'].includes(name)) continue;

    if (name === 'style') {
      const filtered = filterStyleAttribute(value);
      if (filtered) {
        parts.push(`style="${escapeHtmlAttribute(filtered)}"`);
      }
      continue;
    }

    if (name === 'href') {
      if (!isSafeHref(value)) continue;
      parts.push(`href="${escapeHtmlAttribute(normalizeHref(value))}"`);
      continue;
    }

    if (name === 'target') {
      if (value === '_blank') {
        parts.push('target="_blank"');
      }
      continue;
    }
  }

  return parts.length ? ' ' + parts.join(' ') : '';
}

/**
 * Sanitiza HTML permitiendo solo un subset seguro de etiquetas y atributos.
 * Elimina scripts, handlers de eventos, iframes y estilos no permitidos.
 */
export function sanitizeHtml(html: string): string {
  if (!html) return '';

  // Eliminar scripts y estilos embebidos por completo.
  let sanitized = html
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '');

  // Eliminar cualquier atributo on* antes de procesar etiquetas.
  sanitized = sanitized.replace(/\s+on\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s">]+)/gi, '');

  // Procesar etiquetas restantes.
  sanitized = sanitized.replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)[^>]*>/g, (fullMatch, tagName) => {
    const tag = tagName.toLowerCase();
    const isClosing = fullMatch.startsWith('</');
    const isSelfClosing = fullMatch.endsWith('/>') || tag === 'br';

    if (!ALLOWED_TAGS.includes(tag)) {
      // Dejar un espacio entre bloques al eliminar etiquetas no permitidas.
      return BLOCK_TAGS.has(tag) ? ' ' : '';
    }

    if (isClosing) {
      return `</${tag}>`;
    }

    const attrsMatch = fullMatch.match(/^<[a-zA-Z][a-zA-Z0-9]*\s*(.*?)\/?>$/s);
    const attrs = attrsMatch ? attrsMatch[1] : '';
    const filteredAttrs = filterAttributes(tag, attrs);

    if (isSelfClosing || tag === 'br') {
      return `<${tag}${filteredAttrs}>`;
    }
    return `<${tag}${filteredAttrs}>`;
  });

  // Colapsar espacios múltiples dejados por etiquetas eliminadas.
  sanitized = sanitized.replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n');
  return sanitized.trim();
}

const HTML_ENTITY_MAP: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  '#39': "'",
  '#x27': "'",
  nbsp: ' ',
};

function decodeHtmlEntities(text: string): string {
  return text.replace(/&(\w+|#\d+|#x[0-9a-fA-F]+);/g, (match, entity) => {
    return HTML_ENTITY_MAP[entity] ?? match;
  });
}

/**
 * Convierte HTML a texto plano, preservando saltos de línea de bloques.
 */
export function htmlToPlainText(html: string): string {
  if (!html) return '';
  let text = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>|<\/div>|<\/h[1-6]>|<\/li>|<\/blockquote>/gi, '\n')
    .replace(/<[^>]+>/g, '');

  text = decodeHtmlEntities(text);
  text = text.replace(/\n{3,}/g, '\n\n').trim();
  return text;
}

/**
 * Conversión Markdown muy básica para preview de borradores legacy.
 */
export function markdownToHtml(markdown: string): string {
  if (!markdown) return '';
  return (
    markdown
      .replace(/^### (.*$)/gim, '<h3>$1</h3>')
      .replace(/^## (.*$)/gim, '<h2>$1</h2>')
      .replace(/^# (.*$)/gim, '<h1>$1</h1>')
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.*?)\*/g, '<em>$1</em>')
      .replace(/~~(.*?)~~/g, '<s>$1</s>')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank">$1</a>')
      .replace(/^- (.*$)/gim, '<li>$1</li>')
      .replace(/^\d+\. (.*$)/gim, '<li>$1</li>')
      .replace(/(<li>.*<\/li>)/s, '<ul>$1</ul>')
      .replace(/\n/g, '<br>')
  );
}

/**
 * Renderiza el cuerpo de un borrador: HTML si existe, Markdown como fallback.
 */
export function renderDraftBody(draft: { content?: string; content_html?: string | null }): string {
  if (draft.content_html && draft.content_html.trim()) {
    return sanitizeHtml(draft.content_html);
  }
  return markdownToHtml(draft.content || '');
}

/**
 * Convierte texto plano a HTML mínimo para inicializar el editor WYSIWYG
 * cuando no hay HTML guardado (legacy o borradores vacíos).
 */
export function plainTextToHtml(text: string): string {
  if (!text) return '<p><br></p>';
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
  const paragraphs = escaped.split(/\n\n+/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`);
  return paragraphs.join('');
}
