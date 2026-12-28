const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', bull: '•', middot: '·', hellip: '...' };
export const decode = (s) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
  if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? m;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
});

// HTML to plain lines; list items start with "• ".
export function htmlToText(html = '') {
  let s = String(html);
  if (!/<\w/.test(s) && /&lt;\w/.test(s)) s = decode(s); // some boards escape their HTML
  s = s.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<li\b[^>]*>/gi, '\n• ').replace(/<(br|\/p|\/div|\/h\d|\/li|\/ul|\/ol|\/tr|p|div|h\d)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return decode(s).replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/•\n+/g, '• ').replace(/\n{3,}/g, '\n\n').trim();
}

export const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const words = (s) => (s || '').toLowerCase().match(/[a-z][a-z0-9+#.]*[a-z0-9+#]|[a-z]/g) || [];
