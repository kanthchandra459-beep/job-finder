// Any other employer: find the job board behind a careers page, or read the job data that
// sites publish for search engines (schema.org JobPosting).
import { fetchPage, fetchJson } from '../net.js';
import { htmlToText, decode, tagBlocks } from '../text.js';
import { detectBoard, boards } from './boards.js';

const list = (x) => [].concat(x ?? []);
const typeIs = (n, t) => list(n?.['@type']).includes(t);

export function readPostings(html, pageUrl) {
  const found = [];
  const walk = (n) => {
    if (Array.isArray(n)) return n.forEach(walk);
    if (!n || typeof n !== 'object') return;
    if (typeIs(n, 'JobPosting')) return found.push(n);
    for (const k of ['@graph', 'itemListElement', 'item', 'mainEntity']) if (n[k]) walk(n[k]);
  };
  for (const b of tagBlocks(html, 'script')) {
    if (!b.attrs.toLowerCase().includes('application/ld+json')) continue;
    try { walk(JSON.parse(b.body.trim())); } catch { /* a site's broken block is skipped */ }
  }
  return found.filter((p) => typeof p.title === 'string').map((p) => {
    let url = pageUrl;
    try { const u = new URL(p.url || pageUrl, pageUrl); if (u.protocol === 'https:') url = u.href; } catch { /* keep the page's address */ }
    const v = p.baseSalary?.value;
    return {
      ref: url === pageUrl ? `${url}#${p.title}` : url, title: decode(p.title), employer: typeof p.hiringOrganization === 'string' ? p.hiringOrganization : p.hiringOrganization?.name || '',
      location: list(p.jobLocation).map((l) => [l?.address?.addressLocality, l?.address?.addressRegion].filter((x) => typeof x === 'string').join(', ')).filter(Boolean).join('; '),
      remote: p.jobLocationType === 'TELECOMMUTE', url, applyUrl: url, posted: String(p.datePosted || '').slice(0, 10), closes: String(p.validThrough || '').slice(0, 10),
      type: list(p.employmentType).join(', '), pay: v?.minValue ? `${v.minValue} to ${v.maxValue ?? ''} ${v.unitText || ''}`.trim() : '', description: htmlToText(p.description),
    };
  });
}

// Used when someone adds an employer by its careers page address.
export async function inspectCareersPage(address) {
  const direct = detectBoard(address);
  if (direct) return { board: direct, url: boards[direct.kind].url(direct) };
  const { url, html } = await fetchPage(address);
  const board = detectBoard(url) || detectBoard(decode(html));
  if (board) return { board, url: boards[board.kind].url(board) };
  const jobs = readPostings(html, url);
  return jobs.length ? { board: { kind: 'page', page: url }, url, count: jobs.length } : null;
}

// One job from its own link.
export async function readJobLink(address) {
  const cfg = detectBoard(address);
  if (cfg && cfg.kind === 'workday') {
    const ref = new URL(address).pathname.match(/\/job\/.+$/)?.[0]?.replace(/\/apply.*$/, '');
    if (ref) {
      const job = { ref, title: '', url: address, location: '' };
      const info = (await fetchJson(boards.workday.base(cfg) + ref)).jobPostingInfo;
      return { ...job, title: info?.title || '', employer: cfg.tenant, ...(await boards.workday.detail(cfg, job)) };
    }
  } else if (cfg) {
    const all = await boards[cfg.kind].list(cfg, { terms: [''], locations: [], remote: true });
    const hit = all.find((j) => address.includes(j.ref));
    if (hit) { const { text, ...job } = hit; return { ...job, employer: cfg.slug, ...(text ? { description: text() } : job.description ? {} : await boards[cfg.kind].detail(cfg, job)) }; }
  }
  const { url, html } = await fetchPage(address);
  return readPostings(html, url)[0] || null;
}
