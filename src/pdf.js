// A single-column resume with real text, which applicant tracking systems can read.
import PDFDocument from 'pdfkit';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const WIN_ANSI = /^[\x20-\x7e\xa0-\xff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u20ac\u2122\n]*$/;
const INK = '#1a1d21', SOFT = '#4b535c', RULE = '#9aa3ad';

// Sets the resume a little tighter when that saves a page, so the last page never holds only a few lines.
export async function resumePdf(p, r) {
  const first = await render(p, r, 1); if (first.pages < 2) return first.file;
  for (const scale of [0.96, 0.92]) { const next = await render(p, r, scale); if (next.pages < first.pages) return next.file; }
  return first.file;
}

function render(p, r, scale) {
  const contact = [p.location, p.phone, p.email, ...p.links.map((l) => l.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))].filter(Boolean);
  const all = JSON.stringify([p.name, contact, r]);
  const wide = !WIN_ANSI.test(all);
  const doc = new PDFDocument({ size: 'LETTER', margins: { top: scale < 1 ? 38 : 46, bottom: scale < 1 ? 34 : 44, left: 52, right: 52 }, info: { Title: `${p.name} Resume`, Author: p.name }, lang: 'en-US' });
  const chunks = []; const done = new Promise((ok, fail) => { doc.on('data', (c) => chunks.push(c)); doc.on('end', () => ok({ file: Buffer.concat(chunks), pages })); doc.on('error', fail); });
  const body = wide ? 'body' : 'Helvetica', bold = wide ? 'bold' : 'Helvetica-Bold';
  if (wide) { doc.registerFont('body', require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf')); doc.registerFont('bold', require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf')); }
  let pages = 1; doc.on('pageAdded', () => { pages++; }); const gap = 1.8 * (scale < 1 ? 0.6 : 1);
  const size = (wide ? 8.8 : 9.8) * scale; const W = doc.page.width - 104; const bottom = () => doc.page.height - (scale < 1 ? 34 : 44);
  const room = (h) => { if (doc.y + h > bottom()) doc.addPage(); };
  const para = (t, o = {}) => doc.font(o.bold ? bold : body).fontSize(o.size || size).fillColor(o.color || INK).text(t, 52, doc.y, { width: W, lineGap: gap, ...o });
  const heading = (t) => { room(48); doc.moveDown(0.65 * scale); para(t, { bold: true, size: size + 1 }); doc.moveTo(52, doc.y + 0.5).lineTo(52 + W, doc.y + 0.5).lineWidth(0.6).strokeColor(RULE).stroke(); doc.y += 5; };
  const bullet = (t) => {
    doc.font(body).fontSize(size); const h = doc.heightOfString(t, { width: W - 13, lineGap: gap }); room(Math.min(h, 60));
    const y = doc.y; doc.fillColor(SOFT).text('•', 55, y, { lineBreak: false }); doc.fillColor(INK).text(t, 65, y, { width: W - 13, lineGap: gap }); doc.y += 2;
  };
  const listSection = (t, items) => { if (items.length) { heading(t); items.forEach(bullet); } };

  para(p.name, { bold: true, size: 19 });
  if (r.headline) para(r.headline, { color: SOFT, size: size + 0.6 });
  doc.y += 2; para(contact.join('  |  '), { color: SOFT, size: size - 0.5 });
  if (r.summary) { heading('Summary'); para(r.summary); }
  if (r.skills.length) { heading('Skills'); para(r.skills.join(', ')); }
  if (r.awardsFirst) listSection('Awards', r.awards);
  if (r.jobs.length) heading('Experience');
  r.jobs.forEach((j, i) => {
    if (i) doc.y += 5;
    const first = j.bullets[0]?.text || ''; doc.font(body).fontSize(size); room(32 + Math.min(40, doc.heightOfString(first, { width: W - 13 })));
    const dates = [j.start, j.end].filter(Boolean).join(' to '); const y = doc.y; doc.font(body).fontSize(size); const dw = doc.widthOfString(dates) + 4;
    doc.font(bold).fillColor(INK).text(j.title, 52, y, { width: W - dw - 10, lineGap: gap }); const after = doc.y;
    doc.font(body).fillColor(SOFT).text(dates, 52 + W - dw, y, { width: dw, align: 'right', lineBreak: false }); doc.y = after;
    const where = [j.company, j.location].filter(Boolean).join(', '); if (where) para(where, { color: SOFT });
    doc.y += 2.5; j.bullets.forEach((b) => bullet(b.text));
  });
  listSection('Projects', r.projects || []);
  if (!r.awardsFirst) listSection('Awards', r.awards);
  listSection('Certifications', r.certifications); listSection('Education', r.education);
  doc.end();
  return done;
}
