const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', bull: '•', middot: '·', hellip: '...' };
export const decode = (s) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
  if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? m;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
});

// Finds <tag ...>...</tag> blocks in one pass. A page is untrusted, and patterns that search
// ahead from every "<" can take minutes on a page built to be slow.
export function tagBlocks(html, tag) {
  const low = html.toLowerCase(), out = []; let i = 0;
  while ((i = low.indexOf(`<${tag}`, i)) >= 0) {
    const open = low.indexOf('>', i); const close = open < 0 ? -1 : low.indexOf(`</${tag}`, open);
    if (close < 0) break;
    if (/[\s>/]/.test(low[i + tag.length + 1])) out.push({ from: i, to: (low.indexOf('>', close) + 1) || low.length, attrs: html.slice(i, open), body: html.slice(open + 1, close) });
    i = close;
  }
  return out;
}
const without = (s, tag) => { let out = '', at = 0; for (const b of tagBlocks(s, tag)) { out += `${s.slice(at, b.from)} `; at = b.to; } return out + s.slice(at); };

// HTML to plain lines; list items start with "• ".
export function htmlToText(html = '') {
  let s = String(html);
  if (!/<\w/.test(s) && /&lt;\w/.test(s)) s = decode(s); // some boards escape their HTML
  s = without(without(s, 'script'), 'style')
    .replace(/<li\b[^<>]*>/gi, '\n• ').replace(/<(br|\/p|\/div|\/h\d|\/li|\/ul|\/ol|\/tr|p|div|h\d)\b[^<>]*>/gi, '\n')
    .replace(/<[^<>]+>/g, '');
  return decode(s).replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/•\n+/g, '• ').replace(/\n{3,}/g, '\n\n').trim();
}

export const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const words = (s) => (s || '').toLowerCase().match(/[a-z][a-z0-9+#.]*[a-z0-9+#]|[a-z]/g) || [];
