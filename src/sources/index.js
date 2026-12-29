import { createHash } from 'node:crypto';
import { pool } from '../net.js';
import { boards } from './boards.js';
import { readPostings } from './page.js';
import { fetchPage } from '../net.js';
import { directory, localSites, statePortals } from './directory.js';
import { searchTerms, titleRelevance, locationFit, stateOf } from '../match.js';

export const jobId = (source, ref) => createHash('sha256').update(`${source}|${ref}`).digest('hex').slice(0, 20);
const FRESH = 6 * 3600 * 1000;
const DETAILS_PER_SOURCE = 20;
const PLACE = { yes: 2, near: 1, maybe: 1 };

const readBoard = (s, q) => (s.kind === 'page'
  ? fetchPage(s.page).then(({ url, html }) => readPostings(html, url))
  : boards[s.kind].list(s, q));

export function saveJob(db, sourceId, job) {
  const id = jobId(sourceId, job.ref);
  db.prepare(`INSERT INTO jobs VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, fetched = excluded.fetched`)
    .run(id, sourceId, JSON.stringify({ ...job, id, title: String(job.title).slice(0, 300), description: String(job.description || '').slice(0, 40000) }), Date.now());
  return id;
}

// Searches every chosen source. One that fails is reported and never stops the others.
export async function runSearch(db, profileId, profile, custom = [], onProgress = () => {}) {
  const all = [...directory, ...custom];
  const picked = all.filter((s) => !s.browserOnly && !profile.skipSources.includes(s.id)
    && (s.area === 'US' || !s.area || profile.locations.some((l) => stateOf(l) === s.area)));
  const query = { terms: searchTerms(profile.targetRoles), locations: profile.locations, remote: profile.remote };
  let done = 0; const start = Date.now();
  const report = await pool(picked, Number(process.env.PLACES_AT_ONCE || 6), async (s) => {
    const row = { id: s.id, name: s.name, sector: s.sector, read: 0, kept: 0 };
    try {
      const jobs = await readBoard(s, query);
      row.read = jobs.length;
      const wanted = jobs.map((j) => [j, titleRelevance(j.title, profile.targetRoles)]).filter(([, rel]) => rel >= 0.5)
        .map(([{ text, ...j }, rel]) => ({ ...j, description: j.description || text?.(), source: s.id, employer: j.employer || s.name, sector: s.sector, area: s.area, rel }))
        .filter((j) => locationFit(j, profile) !== 'no').sort((a, b) => PLACE[locationFit(b, profile)] - PLACE[locationFit(a, profile)] || b.rel - a.rel);
      const known = db.prepare('SELECT data, fetched FROM jobs WHERE id = ?');
      await pool(wanted.slice(0, boards[s.kind]?.detail ? DETAILS_PER_SOURCE : 200), 3, async (j) => {
        if (!j.description && boards[s.kind]?.detail) {
          const old = known.get(jobId(s.id, j.ref));
          try {
            if (old && Date.now() - old.fetched < FRESH && JSON.parse(old.data).description) Object.assign(j, JSON.parse(old.data));
            else Object.assign(j, await boards[s.kind].detail(s, j));
          } catch { row.skipped = (row.skipped || 0) + 1; return; }
        }
        if (!j.description || locationFit(j, profile) === 'no') return; // the full posting can name the real location
        const id = saveJob(db, s.id, j);
        db.prepare('INSERT INTO matches (profile_id, job_id, seen) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET seen = excluded.seen, closed = 0').run(profileId, id, Date.now());
        row.kept++;
      });
      if (s.kind === 'page' || boards[s.kind].full) dropMissing(db, profileId, s.id, new Set(jobs.map((j) => jobId(s.id, j.ref))), start);
    } catch (e) {
      row.error = e.name === 'TimeoutError' ? 'Took too long to answer.' : /fetch failed/i.test(e.message) ? 'Could not be reached.' : e.message;
    }
    onProgress(++done, picked.length);
    return row;
  });
  dropOld(db, profileId);
  return report;
}

// Jobs the employer took down leave the list. One the person started on stays, marked as closed.
function dropMissing(db, profileId, sourceId, listed, start) {
  const rows = db.prepare('SELECT m.job_id id, a.id app FROM matches m JOIN jobs j ON j.id = m.job_id LEFT JOIN applications a ON a.job_id = m.job_id AND a.profile_id = m.profile_id WHERE m.profile_id = ? AND j.source = ? AND m.seen < ?').all(profileId, sourceId, start);
  for (const { id, app } of rows) {
    if (!app) db.prepare('DELETE FROM matches WHERE profile_id = ? AND job_id = ?').run(profileId, id);
    else if (!listed.has(id)) db.prepare('UPDATE matches SET closed = 1 WHERE profile_id = ? AND job_id = ?').run(profileId, id);
  }
}
// Other boards only return what was searched for, so their jobs leave after 30 days without being seen. Jobs the person added stay.
function dropOld(db, profileId) {
  db.prepare("DELETE FROM matches WHERE profile_id = ? AND seen < ? AND job_id IN (SELECT id FROM jobs WHERE source NOT LIKE 'added-%') AND job_id NOT IN (SELECT job_id FROM applications WHERE profile_id = ?)").run(profileId, Date.now() - 30 * 86400000, profileId);
  db.prepare('DELETE FROM jobs WHERE id NOT IN (SELECT job_id FROM matches) AND id NOT IN (SELECT job_id FROM applications)').run();
}

// Sites that don't offer a feed: opened by the person with the search filled in.
export function outsideLinks(profile) {
  const role = profile.targetRoles[0] || ''; const place = profile.locations[0] || (profile.remote ? 'Remote' : '');
  const query = searchTerms(profile.targetRoles)[0] || '';
  const q = encodeURIComponent(role), l = encodeURIComponent(place);
  const states = [...new Set(profile.locations.map(stateOf).filter(Boolean))];
  const people = directory.filter((s) => s.browserOnly && (s.area === 'US' || states.includes(s.area)));
  return [
    ...states.filter((s) => statePortals[s]).map((s) => ({ name: `${s} state jobs`, url: statePortals[s] })),
    { name: 'City, county and state jobs', url: `https://www.governmentjobs.com/jobs?keyword=${q}&location=${l}` },
    { name: 'USAJOBS', url: `https://www.usajobs.gov/Search/Results?k=${q}&l=${l}` },
    { name: 'LinkedIn', url: `https://www.linkedin.com/jobs/search/?keywords=${q}&location=${l}` },
    ...states.flatMap((s) => (localSites[s] || []).map(([name, url]) => ({ name, url, local: s }))),
    ...people.map((s) => ({ name: s.name, url: `${boards[s.kind].url(s)}?q=${encodeURIComponent(query)}` })),
    { name: 'Indeed', url: `https://www.indeed.com/jobs?q=${q}&l=${l}` },
  ];
}
