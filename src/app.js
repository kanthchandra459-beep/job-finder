import express from 'express';
import { randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { hashPassword, checkPassword, decoyHash, createSession, readSession, endSession, createLink, useLink, rateLimiter } from './auth.js';
import { Profile, emptyProfile } from './profile.js';
import { fileToText, textToProfile } from './resume.js';
import { checkKey, readResume, wordResume, AiError } from './ai.js';
import { judge, current } from './judge.js';
import { pool } from './net.js';
import { mailReady, sendLink } from './mail.js';
import { directory, SECTORS } from './sources/directory.js';
import { boards } from './sources/boards.js';
import { inspectCareersPage, readJobLink } from './sources/page.js';
import { runSearch, saveJob, outsideLinks } from './sources/index.js';
import { scoreJob, titleRelevance } from './match.js';
import { buildVariants, applyAiWording, fingerprint } from './tailor.js';
import { resumePdf } from './pdf.js';
import { buildDashboard } from './dashboard.js';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)));
class Problem extends Error { constructor(status, message) { super(message); this.status = status; } }
const need = (ok, status, message) => { if (!ok) throw new Problem(status, message); };
// Ids are never reused, so nothing left from a deleted person can reach a new one.
const newId = () => randomInt(1, 2 ** 47);
const now = () => new Date().toISOString();
const AFTER_APPROVAL = ['applied', 'interview', 'offer', 'rejected', 'withdrawn'];

export function createApp(db) {
  const app = express(); const searches = new Map(), checks = new Map(), scores = new Map();
  if (process.env.TRUST_PROXY) app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({ 'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; frame-ancestors 'self'; base-uri 'none'; form-action 'self'; object-src 'none'", 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Opener-Policy': 'same-origin', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', ...(process.env.SECURE_COOKIES ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}), 'Referrer-Policy': 'no-referrer' });
    next();
  });
  app.get('/healthz', (req, res) => { db.prepare('SELECT 1').get(); res.json({ ok: true, version }); });
  app.use(express.static(fileURLToPath(new URL('../public', import.meta.url))));
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    // Browsers can't add this header from another site, so forged requests stop here.
    if (req.method !== 'GET' && req.get('x-job-finder') !== '1') return next(new Problem(403, 'This request did not come from the app.'));
    req.token = (req.headers.cookie || '').match(/(?:^|; )jf=([\w-]+)/)?.[1];
    req.user = readSession(db, req.token); next();
  });
  app.use('/api', express.json({ limit: '1mb' }));

  // ---------- Accounts ----------
  const signLimit = rateLimiter(20, 15 * 60000); const accountLimit = rateLimiter(10, 15 * 60000); const searchLimit = rateLimiter(20, 60 * 60000); const readLimit = rateLimiter(60, 60 * 60000);
  const cookie = (res, token, age) => res.cookie('jf', token, { httpOnly: true, sameSite: 'lax', secure: Boolean(process.env.SECURE_COOKIES), maxAge: age, path: '/' });
  const creds = (b) => { const email = String(b?.email || '').trim().toLowerCase(), password = String(b?.password || ''); need(/^\S+@\S+\.\S+$/.test(email) && email.length < 200, 400, 'Enter a full email address.'); need(password.length <= 200, 400, 'That password is too long.'); return { email, password }; };

  app.get('/api/me', (req, res) => res.json({ user: req.user ? { email: req.user.email, confirmed: Boolean(req.user.confirmed) } : null, mail: mailReady(), contact: process.env.CONTACT_EMAIL || null, ai: Boolean(req.user && aiFor(req.user.id)), usajobs: boards.usajobs.ready(), needsCode: Boolean(process.env.SIGNUP_CODE), sectors: SECTORS }));
  app.post('/api/signup', async (req, res) => {
    need(signLimit(req.ip), 429, 'Too many tries. Wait 15 minutes.');
    const { email, password } = creds(req.body);
    need(!process.env.SIGNUP_CODE || req.body.code === process.env.SIGNUP_CODE, 403, 'That invite code is not right.');
    need(password.length >= 10, 400, 'Use a password of at least 10 characters.');
    const pass = await hashPassword(password);
    need(!db.prepare('SELECT 1 FROM users WHERE email = ?').get(email), 409, 'That email already has an account. Sign in instead.');
    const { lastInsertRowid } = db.prepare('INSERT INTO users (id, email, pass, created, confirmed) VALUES (?, ?, ?, ?, ?)').run(newId(), email, pass, now(), mailReady() ? 0 : 1);
    if (mailReady()) mailTo({ id: lastInsertRowid, email }, 'confirm');
    cookie(res, createSession(db, lastInsertRowid), 30 * 86400000); res.json({ ok: true });
  });
  app.post('/api/login', async (req, res) => {
    need(signLimit(req.ip), 429, 'Too many tries. Wait 15 minutes.');
    const { email, password } = creds(req.body); need(accountLimit(email), 429, 'Too many tries for this account. Wait 15 minutes.'); const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    const ok = await checkPassword(password, u?.pass || decoyHash);
    need(u && ok, 401, 'That email and password do not match.');
    cookie(res, createSession(db, u.id), 30 * 86400000); res.json({ ok: true });
  });
  // Links go out in the background, and the answer is the same whether or not the email has an account.
  const mailLimit = rateLimiter(3, 60 * 60000);
  const mailTo = (u, kind) => { if (mailLimit(`${kind}-${u.id}`)) sendLink(kind, u.email, createLink(db, u.id, kind)).catch((e) => console.error('Email not sent:', e.message)); };
  app.post('/api/forgot', (req, res) => {
    need(signLimit(req.ip), 429, 'Too many tries. Wait 15 minutes.'); need(mailReady(), 400, 'This copy of the app can not send email. Ask the person who runs it to reset the password.');
    const u = db.prepare('SELECT id, email FROM users WHERE email = ?').get(creds(req.body).email); if (u) mailTo(u, 'reset'); res.json({ ok: true });
  });
  app.post('/api/reset', async (req, res) => {
    need(signLimit(req.ip), 429, 'Too many tries. Wait 15 minutes.'); const next = String(req.body?.next || ''); need(next.length >= 10 && next.length <= 200, 400, 'Use a new password of at least 10 characters.');
    const pass = await hashPassword(next); const id = useLink(db, req.body?.token, 'reset'); need(id, 400, 'This link was used already or is too old. Ask for a new one.');
    db.prepare('UPDATE users SET pass = ?, confirmed = 1 WHERE id = ?').run(pass, id); db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id); // signs out every device
    cookie(res, createSession(db, id), 30 * 86400000); res.json({ ok: true });
  });
  app.post('/api/confirm', (req, res) => {
    need(signLimit(req.ip), 429, 'Too many tries. Wait 15 minutes.'); const id = useLink(db, req.body?.token, 'confirm'); need(id, 400, 'This link was used already or is too old. Sign in to get a new one.');
    db.prepare('UPDATE users SET confirmed = 1 WHERE id = ?').run(id); res.json({ ok: true });
  });
  app.post('/api/logout', (req, res) => { endSession(db, req.token); cookie(res, '', 0); res.json({ ok: true }); });

  app.use('/api', (req, res, next) => next(req.user ? undefined : new Problem(401, 'Sign in first.')));
  const checkOwn = async (req) => {
    need(accountLimit(`own-${req.user.id}`), 429, 'Too many tries. Wait 15 minutes.');
    need(await checkPassword(String(req.body?.password || '').slice(0, 200), db.prepare('SELECT pass FROM users WHERE id = ?').get(req.user.id).pass), 403, 'That password is not right.');
  };
  app.post('/api/confirm-again', (req, res) => { need(mailReady(), 400, 'This copy of the app can not send email.'); if (!req.user.confirmed) mailTo(req.user, 'confirm'); res.json({ ok: true }); });
  // Until the email is confirmed, an account can only be confirmed or deleted.
  app.use('/api', (req, res, next) => next(req.user.confirmed || !mailReady() || (req.method === 'DELETE' && req.path === '/me') ? undefined : new Problem(403, 'Confirm your email first.')));
  app.post('/api/password', async (req, res) => {
    await checkOwn(req); const next = String(req.body?.next || ''); need(next.length >= 10 && next.length <= 200, 400, 'Use a new password of at least 10 characters.');
    db.prepare('UPDATE users SET pass = ? WHERE id = ?').run(await hashPassword(next), req.user.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(req.user.id); cookie(res, createSession(db, req.user.id), 30 * 86400000); res.json({ ok: true }); // other devices are signed out
  });
  app.get('/api/export', (req, res) => {
    const people = db.prepare('SELECT id, data FROM profiles WHERE user_id = ?').all(req.user.id).map((r) => ({ profile: JSON.parse(r.data), applications: db.prepare('SELECT a.status, a.variants, a.chosen, a.approved_at, a.history, j.data FROM applications a JOIN jobs j ON j.id = a.job_id WHERE a.profile_id = ?').all(r.id).map((a) => ({ status: a.status, chosen: a.chosen, approvedAt: a.approved_at, history: JSON.parse(a.history), job: JSON.parse(a.data), resumes: JSON.parse(a.variants) })) }));
    res.set('Content-Disposition', 'attachment; filename="job-finder-data.json"').json({ email: req.user.email, people });
  });
  app.delete('/api/me', async (req, res) => {
    await checkOwn(req);
    for (const { id } of db.prepare('SELECT id FROM profiles WHERE user_id = ?').all(req.user.id)) removeProfile(id);
    for (const { id } of db.prepare('SELECT id FROM sources WHERE user_id = ?').all(req.user.id)) db.prepare('DELETE FROM jobs WHERE source = ?').run(`own-${id}`);
    db.prepare('DELETE FROM users WHERE id = ?').run(req.user.id); cookie(res, '', 0); res.json({ ok: true });
  });
  const removeProfile = (id) => { searches.delete(id); scores.delete(id); if (checks.has(id)) checks.get(id).stop = true; checks.delete(id); db.prepare('DELETE FROM profiles WHERE id = ?').run(id); db.prepare('DELETE FROM jobs WHERE source = ?').run(`added-${id}`); };

  // ---------- People ----------
  const getProfile = (req) => {
    const row = db.prepare('SELECT * FROM profiles WHERE id = ? AND user_id = ?').get(Number(req.params.pid), req.user.id);
    need(row, 404, 'That person was not found.'); return { id: row.id, ...Profile.parse(JSON.parse(row.data)) };
  };
  const parseProfile = (body) => { const r = Profile.safeParse(body); need(r.success, 400, r.success ? '' : `Check this part of the profile: ${r.error.issues[0].path.join(' ')}.`); return r.data; };
  app.get('/api/profiles', (req, res) => res.json(db.prepare('SELECT id, data FROM profiles WHERE user_id = ? ORDER BY id').all(req.user.id).map((r) => ({ id: r.id, name: JSON.parse(r.data).name || 'New person' }))));
  app.post('/api/profiles', (req, res) => {
    need(db.prepare('SELECT COUNT(*) n FROM profiles WHERE user_id = ?').get(req.user.id).n < 20, 400, 'One account can hold 20 people.');
    const data = parseProfile(req.body?.name ? req.body : emptyProfile());
    res.json({ id: Number(db.prepare('INSERT INTO profiles (id, user_id, data, updated) VALUES (?, ?, ?, ?)').run(newId(), req.user.id, JSON.stringify(data), now()).lastInsertRowid) });
  });
  app.get('/api/profiles/:pid', (req, res) => res.json(getProfile(req)));
  app.put('/api/profiles/:pid', (req, res) => { const { id } = getProfile(req); const data = parseProfile(req.body); db.prepare('UPDATE profiles SET data = ?, updated = ? WHERE id = ?').run(JSON.stringify(data), now(), id); res.json({ id, ...data }); });
  app.delete('/api/profiles/:pid', (req, res) => { removeProfile(getProfile(req).id); res.json({ ok: true }); });

  // ---------- AI ----------
  // An account's own key pays for its own use, up to its monthly limit. A key in the settings file is shared, with a daily limit.
  const aiSettings = (userId) => { const r = db.prepare('SELECT * FROM ai_settings WHERE user_id = ?').get(userId); const key = r && db.vault.open(r.key); return key ? { ...r, key } : undefined; };
  const month = () => now().slice(0, 7);
  const spentBy = (userId) => db.prepare('SELECT usd FROM ai_spend WHERE user_id = ? AND month = ?').get(userId, month())?.usd || 0;
  function aiFor(userId) {
    const own = aiSettings(userId); const key = own?.key || process.env.ANTHROPIC_API_KEY; if (!key) return null;
    return { key, auto: own?.auto || 0, monthly: own?.monthly, spent: (usd) => db.prepare('INSERT INTO ai_spend SELECT id, ?, ? FROM users WHERE id = ? ON CONFLICT DO UPDATE SET usd = usd + excluded.usd').run(month(), usd, userId) };
  }
  const LIMIT = 'The AI spending limit is reached';
  const aiAllowed = (userId) => {
    const own = aiSettings(userId); if (own) return spentBy(userId) < own.monthly;
    const day = now().slice(0, 10); const n = db.prepare('SELECT n FROM ai_usage WHERE user_id = ? AND day = ?').get(userId, day)?.n || 0;
    if (n >= Number(process.env.AI_DAILY_LIMIT || 40)) return false;
    db.prepare('INSERT INTO ai_usage VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1').run(userId, day); return true;
  };

  const aiView = (userId) => { const own = aiSettings(userId); return { on: Boolean(aiFor(userId)), own: Boolean(own), ending: own?.key.slice(-4), monthly: own?.monthly ?? 5, auto: own?.auto ?? 10, spent: spentBy(userId) }; };
  app.get('/api/ai', (req, res) => res.json(aiView(req.user.id)));
  app.put('/api/ai', async (req, res) => {
    need(readLimit(req.user.id), 429, 'Too many tries this hour. Try again later.');
    const key = String(req.body?.key || '').trim(), monthly = Number(req.body?.monthly), auto = Number(req.body?.auto); const old = aiSettings(req.user.id);
    need(key || old, 400, 'Paste the API key.'); need(monthly >= 1 && monthly <= 1000, 400, 'Set a monthly limit from $1 to $1,000.'); need([0, 10, 25].includes(auto), 400, 'Choose how many jobs to check after a search.');
    if (key) {
      need(/^sk-ant-[\w-]{20,300}$/.test(key) && !key.startsWith('sk-ant-admin'), 400, 'That does not look like a Claude API key. It starts with sk-ant-');
      try { await checkKey(key); } catch (e) { throw new Problem(400, e.message); }
    }
    db.prepare('INSERT INTO ai_settings SELECT id, ?, ?, ? FROM users WHERE id = ? ON CONFLICT DO UPDATE SET key = excluded.key, monthly = excluded.monthly, auto = excluded.auto').run(db.vault.seal(key || old.key), monthly, auto, req.user.id);
    res.json(aiView(req.user.id));
  });
  app.delete('/api/ai', (req, res) => { db.prepare('DELETE FROM ai_settings WHERE user_id = ?').run(req.user.id); res.json(aiView(req.user.id)); });

  // Checks jobs one after another in the background. The first runs alone so the rest can reuse its saved profile.
  function startCheck(userId, p, jobs) {
    if (checks.get(p.id)?.running) return;
    const state = { running: true, done: 0, total: jobs.length, checked: 0, failed: 0 }; checks.set(p.id, state);
    const one = async (job) => {
      if (state.stop || state.error) return;
      const ai = aiFor(userId); if (!ai || !aiAllowed(userId)) { state.error = ai ? `${LIMIT}.` : 'The API key was removed.'; return; }
      try { await judge(db, ai, p, job); state.checked++; } catch (e) {
        if (!(e instanceof AiError)) throw e;
        state.failed++; if (e.fatal) state.error = e.message;
      }
      state.done++;
    };
    one(jobs[0]).then(() => pool(jobs.slice(1), 3, one)).catch((e) => { console.error('AI check failed:', e); state.error = 'The AI check stopped early.'; }).finally(() => { state.running = false; });
  }
  // The most promising jobs that have no current answer. The title counts most, because the rules can miss skills in the text.
  const toCheck = (p, n) => scoredJobs(p).filter((j) => !j.ai && !j.closed && j.outlook !== 'Ruled out' && !AFTER_APPROVAL.includes(j.status))
    .sort((a, b) => (0.6 * b.rel + 0.004 * (b.fit ?? 40)) - (0.6 * a.rel + 0.004 * (a.fit ?? 40))).slice(0, n).map((j) => getJob(p, j.id));

  app.post('/api/read-resume', express.raw({ type: 'application/octet-stream', limit: '8mb' }), async (req, res) => {
    need(readLimit(req.user.id), 429, 'Too many files this hour. Try again later.');
    let text;
    try { text = Buffer.isBuffer(req.body) ? await fileToText(req.body) : String(req.body?.text || ''); } catch (e) { throw new Problem(400, /^(Use a|This) /.test(e.message) ? e.message : 'That file could not be read. Try a PDF or Word (.docx) file.'); }
    need(text.trim().length > 100, 400, 'There is too little text to read.'); need(text.length < 100000, 400, 'That file is too long to be a resume.');
    const draft = textToProfile(text); let note = '';
    // The built-in reader answers at once. The page then asks again with ?ai=1, which can take a minute or two.
    const ai = req.query.ai ? aiFor(req.user.id) : null;
    if (ai && !aiAllowed(req.user.id)) note = `${LIMIT}.`;
    else if (ai) {
      try { return res.json({ profile: Profile.parse({ ...draft, ...await readResume(ai, text) }), ai: true }); } catch (e) { note = e instanceof AiError ? e.message : 'The AI answer did not fit the profile.'; }
    }
    res.json({ profile: draft, ai: false, note });
  });

  // ---------- Where to search ----------
  const customSources = (userId) => db.prepare('SELECT id, data FROM sources WHERE user_id = ?').all(userId).map((r) => ({ ...JSON.parse(r.data), id: `own-${r.id}`, own: true }));
  app.get('/api/profiles/:pid/sources', (req, res) => {
    const p = getProfile(req);
    res.json({ sources: [...directory, ...customSources(req.user.id)].filter((s) => !s.browserOnly).map((s) => ({ id: s.id, name: s.name, sector: s.sector, area: s.area, own: s.own, url: s.kind === 'page' ? s.page : boards[s.kind].url(s), needsKey: s.kind === 'usajobs' && !boards.usajobs.ready() })), outside: outsideLinks(p) });
  });
  app.post('/api/sources', async (req, res) => {
    need(readLimit(req.user.id), 429, 'Too many pages this hour. Try again later.');
    const name = String(req.body?.name || '').trim().slice(0, 100), url = String(req.body?.url || '').trim(); need(name && URL.canParse(url), 400, 'Enter the employer name and the full address of its careers page.');
    let found; try { found = await inspectCareersPage(url); } catch (e) { throw new Problem(400, `That page could not be read. ${publicReason(e)}`); }
    need(found, 422, 'No readable job list was found on that page. You can still add single jobs from it with "Add a job".');
    const sector = SECTORS.includes(req.body.sector) ? req.body.sector : 'Other';
    db.prepare('INSERT INTO sources (id, user_id, data) VALUES (?, ?, ?)').run(newId(), req.user.id, JSON.stringify({ name, sector, ...found.board }));
    res.json({ ok: true, board: boards[found.board.kind]?.label || 'its own page' });
  });
  app.delete('/api/sources/:id', (req, res) => { db.prepare('DELETE FROM sources WHERE id = ? AND user_id = ?').run(Number(req.params.id.replace('own-', '')), req.user.id); res.json({ ok: true }); });

  app.post('/api/profiles/:pid/search', (req, res) => {
    const p = getProfile(req); need(p.targetRoles.length, 400, 'Add at least one job title to look for.'); need(p.locations.length || p.remote, 400, 'Add a location, or turn on remote jobs.');
    if (searches.get(p.id)?.running) return res.json({ ok: true });
    need([...searches.values()].filter((s) => s.running).length < Number(process.env.SEARCHES_AT_ONCE || 5), 503, 'Several searches are running. Try again in a minute.');
    need(searchLimit(req.user.id), 429, 'That is a lot of searches. Try again in an hour.');
    const userId = req.user.id; const state = { running: true, done: 0, total: 0, report: null }; searches.set(p.id, state);
    runSearch(db, p.id, p, customSources(req.user.id), (done, total) => Object.assign(state, { done, total }))
      .then((report) => { state.report = report; const ai = aiFor(userId); if (ai?.auto) { const jobs = toCheck(p, ai.auto); if (jobs.length) startCheck(userId, p, jobs); } }).catch((e) => { console.error('Search failed:', e); state.error = 'The search stopped early.'; })
      .finally(() => { state.running = false; state.finished = now(); });
    res.json({ ok: true });
  });
  app.get('/api/profiles/:pid/search', (req, res) => res.json(searches.get(getProfile(req).id) || { running: false }));

  // ---------- Jobs ----------
  const isClosed = (p, jid) => Boolean(db.prepare('SELECT closed FROM matches WHERE profile_id = ? AND job_id = ?').get(p.id, jid)?.closed);
  const getJob = (p, jid) => { const r = db.prepare('SELECT j.data FROM jobs j JOIN matches m ON m.job_id = j.id WHERE m.profile_id = ? AND j.id = ?').get(p.id, jid); need(r, 404, 'That job was not found.'); return JSON.parse(r.data); };
  const scoredJobs = (p) => {
    const rows = db.prepare('SELECT j.data, j.fetched, m.closed, a.status, g.hash, g.at, g.data judged FROM matches m JOIN jobs j ON j.id = m.job_id LEFT JOIN judgements g ON g.job_id = j.id AND g.profile_id = m.profile_id LEFT JOIN applications a ON a.job_id = j.id AND a.profile_id = m.profile_id WHERE m.profile_id = ? AND m.hidden = 0 ORDER BY m.seen DESC LIMIT 600').all(p.id);
    const order = { Good: 3, Fair: 2, Low: 1, Unknown: 0, 'Ruled out': -1 };
    // Scoring reads every posting, so results are kept until the profile, the posting, the AI answer or the day changes.
    const key = JSON.stringify([now().slice(0, 10), p]); let kept = scores.get(p.id);
    if (kept?.key !== key) { if (scores.size > 50) scores.clear(); kept = { key, jobs: new Map() }; scores.set(p.id, kept); }
    const score = ({ data, fetched, status, closed, ...g }) => { const j = JSON.parse(data); const s = scoreJob(j, p, current(g, p, j)); return { id: j.id, ai: s.ai, title: j.title, employer: j.employer, sector: j.sector, rel: titleRelevance(j.title, p.targetRoles), location: j.location, remote: j.remote, posted: j.posted, pay: j.pay, fit: s.fit, outlook: s.outlook, missing: s.skills.missing }; };
    return rows.map((r) => { const at = `${r.fetched} ${r.at || ''}`; const id = JSON.parse(r.data).id; let old = kept.jobs.get(id); if (old?.at !== at) { old = { at, row: score(r) }; kept.jobs.set(id, old); } return { ...old.row, status: r.status, closed: Boolean(r.closed) }; })
      .sort((a, b) => order[b.outlook] - order[a.outlook] || (b.fit ?? -1) * (0.5 + b.rel / 2) - (a.fit ?? -1) * (0.5 + a.rel / 2));
  };
  const listApps = (p) => db.prepare('SELECT a.id, a.status, a.updated, j.data, m.closed FROM applications a JOIN jobs j ON j.id = a.job_id LEFT JOIN matches m ON m.job_id = j.id AND m.profile_id = a.profile_id WHERE a.profile_id = ? ORDER BY a.updated DESC').all(p.id).map((r) => { const j = JSON.parse(r.data); return { id: r.id, status: r.status, updated: r.updated, jobId: j.id, title: j.title, employer: j.employer, location: j.location, closed: Boolean(r.closed) }; });
  app.get('/api/profiles/:pid/jobs', (req, res) => res.json(scoredJobs(getProfile(req)).map(({ missing, ...j }) => j)));
  app.get('/api/profiles/:pid/dashboard', (req, res) => {
    const p = getProfile(req); const last = db.prepare("SELECT MAX(m.seen) t FROM matches m JOIN jobs j ON j.id = m.job_id WHERE m.profile_id = ? AND j.source NOT LIKE 'added-%'").get(p.id).t;
    const finished = searches.get(p.id)?.finished; const at = Math.max(last || 0, finished ? Date.parse(finished) : 0);
    res.json(buildDashboard(p, scoredJobs(p), listApps(p), at ? new Date(at).toISOString() : null));
  });
  app.get('/api/profiles/:pid/jobs/:jid', (req, res) => { const p = getProfile(req); const job = getJob(p, req.params.jid); const a = db.prepare('SELECT id, status FROM applications WHERE profile_id = ? AND job_id = ?').get(p.id, job.id); const g = db.prepare('SELECT hash, data judged FROM judgements WHERE profile_id = ? AND job_id = ?').get(p.id, job.id); const judged = current(g, p, job); res.json({ job, score: scoreJob(job, p, judged), outdated: Boolean(g) && !judged, closed: isClosed(p, job.id), application: a || null }); });
  const readyForAi = (req, p) => { need(aiFor(req.user.id), 400, 'Add a Claude API key on the AI page first.'); need(p.jobs.length || p.skills.length, 400, 'Add a resume to the profile first.'); };
  app.post('/api/profiles/:pid/jobs/:jid/check', async (req, res) => {
    const p = getProfile(req); const job = getJob(p, req.params.jid); readyForAi(req, p); need(aiAllowed(req.user.id), 429, `${LIMIT}. You can change it on the AI page.`);
    try { await judge(db, aiFor(req.user.id), p, job); } catch (e) { if (e instanceof AiError) throw new Problem(502, e.message); throw e; }
    res.json({ ok: true });
  });
  app.post('/api/profiles/:pid/check', (req, res) => {
    const p = getProfile(req); readyForAi(req, p); need([10, 25].includes(req.body?.count), 400, 'Choose 10 or 25 jobs.');
    const jobs = checks.get(p.id)?.running ? [] : toCheck(p, req.body.count); if (jobs.length) startCheck(req.user.id, p, jobs); res.json({ total: jobs.length });
  });
  app.get('/api/profiles/:pid/check', (req, res) => res.json(checks.get(getProfile(req).id) || { running: false }));
  app.delete('/api/profiles/:pid/check', (req, res) => { const c = checks.get(getProfile(req).id); if (c) c.stop = true; res.json({ ok: true }); });
  app.post('/api/profiles/:pid/jobs/:jid/hide', (req, res) => { const p = getProfile(req); db.prepare('UPDATE matches SET hidden = 1 WHERE profile_id = ? AND job_id = ?').run(p.id, req.params.jid); res.json({ ok: true }); });
  app.post('/api/profiles/:pid/jobs', async (req, res) => {
    const p = getProfile(req); need(readLimit(req.user.id), 429, 'Too many pages this hour. Try again later.'); const b = req.body || {}; let job;
    const url = String(b.url || '').trim(); need(!url || (URL.canParse(url) && new URL(url).protocol === 'https:'), 400, 'Use a job link that starts with https://');
    if (b.text) { need(b.title && b.employer && String(b.text).length > 100, 400, 'Add the job title, the employer and the full description.'); job = { title: String(b.title).slice(0, 200), employer: String(b.employer).slice(0, 200), location: String(b.location || '').slice(0, 200), description: String(b.text).slice(0, 40000), url, applyUrl: url, ref: url || `${b.employer}|${b.title}|${String(b.text).slice(0, 200)}` }; }
    else {
      need(url, 400, 'Paste a job link.');
      try { job = await readJobLink(url); } catch (e) { throw new Problem(422, `That link could not be read. ${publicReason(e)} Paste the description instead.`); }
      need(job?.description, 422, 'The job details on that page are not readable from here. Paste the description instead.');
    }
    // Added jobs belong to this person alone, so nobody can change a posting that others see.
    const id = saveJob(db, `added-${p.id}`, { ...job, employer: job.employer || new URL(url).hostname, sector: 'Added by you', source: 'added' });
    db.prepare('INSERT INTO matches (profile_id, job_id, seen) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET hidden = 0, closed = 0, seen = excluded.seen').run(p.id, id, Date.now()); res.json({ id });
  });

  // ---------- Resumes and applications ----------
  const getApp = (req) => {
    const p = getProfile(req); const a = db.prepare('SELECT * FROM applications WHERE id = ? AND profile_id = ?').get(Number(req.params.aid), p.id); need(a, 404, 'That application was not found.');
    return { p, a, job: getJob(p, a.job_id), variants: JSON.parse(a.variants) };
  };
  const stillApproved = ({ p, a, job, variants }) => Boolean(a.approved_hash) && fingerprint(p, variants.find((v) => v.key === a.chosen), job) === a.approved_hash;
  const view = (x) => { const approved = stillApproved(x); return { id: x.a.id, status: x.a.status, chosen: x.a.chosen, approved, lapsed: Boolean(x.a.approved_hash) && !approved && x.a.status === 'approved', approvedAt: x.a.approved_at, history: JSON.parse(x.a.history), variants: x.variants, job: x.job, closed: isClosed(x.p, x.job.id) }; };
  const log = (a, what) => JSON.stringify([...JSON.parse(a.history), { at: now(), what }]);

  app.post('/api/profiles/:pid/jobs/:jid/tailor', async (req, res) => {
    const p = getProfile(req); const job = getJob(p, req.params.jid); need(p.name && p.jobs.length, 400, 'Add your name and at least one job to your profile first.');
    const old = db.prepare('SELECT * FROM applications WHERE profile_id = ? AND job_id = ?').get(p.id, job.id);
    need(!old || !AFTER_APPROVAL.includes(old.status), 409, 'This application was already sent, so its resume is kept as it was.');
    let variants = buildVariants(p, job), note = '';
    const ai = req.body?.ai && aiFor(req.user.id);
    if (ai) {
      if (!aiAllowed(req.user.id)) note = `${LIMIT}, so these use your own wording.`;
      else try { variants = applyAiWording(p, job, variants, await wordResume(ai, p, job)); } catch (e) { if (!(e instanceof AiError)) throw e; note = `${e.message} These use your own wording.`; }
    }
    db.prepare(`INSERT INTO applications (profile_id, job_id, status, variants, history, updated) VALUES (?, ?, 'draft', ?, ?, ?)
      ON CONFLICT (profile_id, job_id) DO UPDATE SET status = 'draft', variants = excluded.variants, chosen = NULL, approved_hash = NULL, approved_at = NULL, history = excluded.history, updated = excluded.updated`)
      .run(p.id, job.id, JSON.stringify(variants), log(old || { history: '[]' }, old ? 'Resume made again' : 'Resume made'), now());
    res.json({ id: db.prepare('SELECT id FROM applications WHERE profile_id = ? AND job_id = ?').get(p.id, job.id).id, note });
  });
  app.get('/api/profiles/:pid/applications', (req, res) => res.json(listApps(getProfile(req))));
  app.get('/api/profiles/:pid/applications/:aid', (req, res) => res.json(view(getApp(req))));
  app.get('/api/profiles/:pid/applications/:aid/resume.pdf', async (req, res) => {
    const { p, variants, job } = getApp(req); const v = variants.find((x) => x.key === req.query.v); need(v, 404, 'That version was not found.');
    const file = `${p.name} Resume ${job.employer}`.normalize('NFKD').replace(/[^\w -]/g, '').trim().replace(/\s+/g, '_').slice(0, 90) || 'Resume';
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `${req.query.download ? 'attachment' : 'inline'}; filename="${file}.pdf"` }); res.send(await resumePdf(p, v));
  });
  // The person's yes. Nothing in this app sends an application; this unlocks the employer's form.
  app.post('/api/profiles/:pid/applications/:aid/approve', (req, res) => {
    const x = getApp(req); const v = x.variants.find((y) => y.key === req.body?.variant);
    need(req.body?.confirm === true && v, 400, 'Choose a resume and confirm.'); need(!AFTER_APPROVAL.includes(x.a.status), 409, 'This application was already sent.');
    db.prepare("UPDATE applications SET status = 'approved', chosen = ?, approved_hash = ?, approved_at = ?, history = ?, updated = ? WHERE id = ?").run(v.key, fingerprint(x.p, v, x.job), now(), log(x.a, `You approved applying with "${v.name}"`), now(), x.a.id);
    res.json(view(getApp(req)));
  });
  app.post('/api/profiles/:pid/applications/:aid/status', (req, res) => {
    const x = getApp(req); const to = req.body?.status; need(AFTER_APPROVAL.includes(to), 400, 'That is not a status.');
    need(AFTER_APPROVAL.includes(x.a.status) || stillApproved(x), 409, 'Approve this application first.');
    db.prepare('UPDATE applications SET status = ?, history = ?, updated = ? WHERE id = ?').run(to, log(x.a, `Marked as ${to}`), now(), x.a.id); res.json(view(getApp(req)));
  });

  app.use('/api', (req, res, next) => next(new Problem(404, 'Not found.')));
  app.use((err, req, res, next) => {
    if (/UNIQUE constraint failed: users.email/.test(err.message)) err = new Problem(409, 'That email already has an account. Sign in instead.'); // eslint-disable-line no-unused-vars
    const status = err.status || 500; if (status >= 500 && !(err instanceof Problem)) console.error(err);
    res.status(status).json({ error: err instanceof Problem ? err.message : status === 413 ? 'That file is too large.' : status < 500 ? 'That request could not be read.' : 'Something went wrong here. Try again.' });
  });
  return app;
}

const publicReason = (e) => (e.name === 'TimeoutError' || e.name === 'AbortError' ? 'It took too long to answer.' : e.code === 'ENOTFOUND' ? 'The address does not exist.' : /^(Use|That|The|Not found)/.test(e.message) ? e.message : 'The site did not answer.');
