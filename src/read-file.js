// Runs in its own thread, so a damaged or hostile file can't freeze or crash the app.
import { parentPort, workerData } from 'node:worker_threads';
import mammoth from 'mammoth';
import { extractTextItems, getDocumentProxy } from 'unpdf';
import { htmlToText } from './text.js';

async function pdfText(buf) {
  const doc = await getDocumentProxy(new Uint8Array(buf));
  if (doc.numPages > 40) throw new Error('This PDF has too many pages to be a resume.');
  const { items } = await extractTextItems(doc);
  const pages = items.map((page) => {
    const rows = []; // text pieces that share a baseline are one line
    for (const it of page) {
      if (!it.str.trim()) continue;
      const row = rows.find((r) => Math.abs(r.y - it.y) < 3);
      if (row) row.items.push(it); else rows.push({ y: it.y, items: [it] });
    }
    return rows.sort((a, b) => b.y - a.y).map((r) => {
      let out = '', end = null;
      for (const it of r.items.sort((a, b) => a.x - b.x)) {
        const gap = end === null ? 0 : it.x - end;
        out += (gap > 14 ? '   ' : gap > 0.8 && !out.endsWith(' ') ? ' ' : '') + it.str; end = it.x + it.width;
      }
      return out.trim();
    }).join('\n');
  });
  const text = pages.join('\n');
  if (text.replace(/\s/g, '').length < 100) throw new Error('This PDF has no readable text. It may be a scan. Try the Word version, or paste the text.');
  return text;
}

try {
  const buf = Buffer.from(workerData);
  const text = buf.subarray(0, 5).toString() === '%PDF-' ? await pdfText(buf) : htmlToText((await mammoth.convertToHtml({ buffer: buf })).value);
  parentPort.postMessage({ text });
} catch (e) { parentPort.postMessage({ error: e.message }); }
