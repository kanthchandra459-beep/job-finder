import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { dropOldFeeds, fetchFeed, keepFeeds } from '../src/net.js';
import { readJobLink } from '../src/sources/page.js';
import { backup, listBackups } from '../src/backup.js';
import { runSearch } from '../src/sources/index.js';
import { scoreJob, titleRelevance } from '../src/match.js';
import { textToProfile } from '../src/resume.js';
import { readRequirements } from '../src/match.js';
import { buildVariants } from '../src/tailor.js';
import { resumePdf } from '../src/pdf.js';
import { extractText, getDocumentProxy } from 'unpdf';
import { RESUME, reply } from './fixtures.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url)); const temp = (t) => { const d = mkdtempSync(join(tmpdir(), 'jf-')); t.after(() => rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })); return d; };
const PLAIN = 'sk-ant-api03-plainplainplainplainplain';

test('a key saved by an older version is encrypted and leaves no readable copy', (t) => {
  const dir = temp(t); let db = openDb(dir); db.exec("INSERT INTO users (id, email, pass, created) VALUES (1, 'a', 'b', 'c')"); db.prepare('INSERT INTO ai_settings VALUES (1, ?, 5, 0)').run(PLAIN); db.close();
  db = openDb(dir); const row = db.prepare('SELECT key FROM ai_settings').get(); assert.match(row.key, /^v1:/); assert.equal(db.vault.open(row.key), PLAIN); backup(db, dir); db.close();
  for (const f of readdirSync(dir, { recursive: true, withFileTypes: true }).filter((x) => x.isFile())) assert.ok(!readFileSync(join(f.parentPath, f.name)).includes(PLAIN), `${f.name} holds the key`);
  rmSync(join(dir, 'secret.key')); db = openDb(dir); assert.equal(db.vault.open(row.key), null, 'another secret can not open it'); db.close();
});

test('seven daily backups are kept', (t) => {
  const dir = temp(t); const db = openDb(dir); for (let d = 1; d <= 9; d++) backup(db, dir, `2026-01-0${d}`);
  assert.equal(listBackups(dir).length, 7); assert.equal(listBackups(dir)[0], 'job-finder-2026-01-03.db'); assert.equal(backup(db, dir, '2026-01-09'), null, 'once a day'); db.close();
});

test('the server starts, reports its health, stops cleanly and can be restored', async (t) => {
  const dir = temp(t); const PORT = String(20000 + Math.floor(Math.random() * 20000)); const env = { ...process.env, DATA_DIR: dir, PORT, HOST: '127.0.0.1', SECRET_KEY: '' };
  const restore = (...a) => spawnSync(process.execPath, ['scripts/restore-backup.js', ...a], { cwd: ROOT, env, encoding: 'utf8' });
  const start = async () => { const p = spawn(process.execPath, ['src/server.js'], { cwd: ROOT, env }); await new Promise((ok, no) => { p.stdout.on('data', (d) => /running/.test(d) && ok()); p.on('exit', () => no(new Error('it stopped'))); }); return p; };
  const stop = (p) => new Promise((r) => { p.removeAllListeners('exit'); p.on('exit', (code) => r(code)); p.kill('SIGTERM'); });
  const p = await start(); const health = await (await fetch(`http://127.0.0.1:${PORT}/healthz`)).json(); assert.equal(health.ok, true);
  const post = await fetch(`http://127.0.0.1:${PORT}/api/signup`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-job-finder': '1' }, body: JSON.stringify({ email: 'a@example.com', password: 'long enough pw' }) }); assert.equal(post.status, 200);
  const day = listBackups(dir)[0].slice(11, 21); assert.match(restore(day).stderr, /is running/);
  const code = await stop(p); if (process.platform !== 'win32') assert.equal(code, 0);
  assert.match(restore('2020-01-01').stderr, /no backup for/); assert.equal(restore(day).status, 0);
  const db = openDb(dir); assert.equal(db.prepare('SELECT COUNT(*) n FROM users').get().n, 0, 'the backup was made before the account'); db.close(); assert.ok(readdirSync(dir).some((f) => f.includes('before-restore')));
  writeFileSync(join(backupPath(dir), `job-finder-${day}.db`), 'damaged'.repeat(500)); assert.notEqual(restore(day).status, 0); assert.ok(existsSync(join(dir, 'job-finder.db')), 'a damaged backup replaces nothing');
});
const backupPath = (dir) => join(dir, 'backups');

test('jobs that were taken down leave, unless the person started on them', async (t) => {
  const real = globalThis.fetch; t.after(() => { globalThis.fetch = real; }); let open = [1, 2, 3];
  globalThis.fetch = async (u) => (String(u).includes('boards/cloudbeds/') ? reply({ jobs: open.map((id) => ({ id, title: 'DevOps Engineer', location: { name: 'Remote - US' }, absolute_url: 'https://x', content: `Requirements: Kubernetes ${id}` })) }) : reply({}, 503));
  const db = openDb(':memory:'); db.exec("INSERT INTO users (id, email, pass, created) VALUES (1, 'a', 'b', 'c'); INSERT INTO profiles VALUES (1, 1, '{}', 'x'), (2, 1, '{}', 'x')");
  const p = { ...textToProfile(RESUME), targetRoles: ['DevOps Engineer'], locations: [], remote: true }; const left = () => db.prepare('SELECT closed FROM matches m JOIN jobs j ON j.id = m.job_id WHERE profile_id = 1 ORDER BY closed').all().map((r) => r.closed);
  await runSearch(db, 1, p); await runSearch(db, 2, p); assert.equal(left().length, 3);
  const two = db.prepare("SELECT id FROM jobs WHERE data LIKE '%Kubernetes 2%'").get().id; db.prepare("INSERT INTO applications (profile_id, job_id, status, variants, updated) VALUES (1, ?, 'draft', '[]', 'x')").run(two);
  await new Promise((r) => setTimeout(r, 5)); open = [3]; await runSearch(db, 1, p); assert.deepEqual(left(), [0, 1]); assert.equal(db.prepare('SELECT COUNT(*) n FROM jobs').get().n, 3, 'other people still see theirs');
  open = null; await runSearch(db, 1, p); assert.equal(left().length, 2, 'a board that fails removes nothing'); open = [2, 3]; await runSearch(db, 1, p); assert.deepEqual(left(), [0, 0], 'a job that comes back is open again');
});

test('jobs from other lines of work are left out, and big lists score quickly', () => {
  const roles = ['DevOps Engineer Lead', 'Cloud Platform Delivery Manager'];
  for (const x of ['Health Information Release Specialist', 'Sr. Counsel, Real Estate & Infrastructure', 'Senior Staff Applied Scientist, Science Platform', 'Strategic Account Executive, Agent Cloud']) assert.ok(titleRelevance(x, roles) < 0.5, x);
  for (const x of ['Senior DevOps Engineer', 'Site Reliability Engineer', 'Platform Engineering Manager', 'Release Manager']) assert.ok(titleRelevance(x, roles) >= 0.5, x);
  assert.ok(titleRelevance('Account Executive, Cloud', ['Account Executive']) >= 0.9); assert.ok(titleRelevance('Data Scientist', ['Data Scientist']) >= 0.9);
  const p = textToProfile(RESUME); const text = 'Requirements:\n' + '• 5+ years with Kubernetes and Terraform in production\n• Lead a team of engineers\n'.repeat(1) + Array.from({ length: 30 }, (_, i) => `• Python and AWS item ${i}`).join('\n');
  const t = performance.now(); for (let i = 0; i < 300; i++) scoreJob({ title: 'DevOps', description: text }, p); assert.ok(performance.now() - t < 6000);
});

test('work in another field never looks like a good match', () => {
  const roles = ['Lead Cloud Architect', 'Senior Cloud Engineer', 'DevOps Engineer'];
  for (const x of ['Senior Android Engineer, Android Platform', 'Senior Growth Marketing Manager (Paid Media) - Self Service Cloud', 'Senior Machine Learning Platform Engineer', 'Senior Product Manager, Cloud', 'Data Platform Engineer']) assert.ok(titleRelevance(x, roles) < 0.5, x);
  for (const x of ['Cloud Engineer', 'Site Reliability Engineer, Data', 'Cloud Security Engineer', 'Staff Software Engineer, Cloud Infrastructure']) assert.ok(titleRelevance(x, roles) >= 0.5, x);
  const s = scoreJob({ title: 'DevOps Engineer', description: 'Requirements:\n• Kubernetes\n• Terraform\n• Python\n• Curiosity\n• Kindness\n• Patience\n• Humor' }, { ...textToProfile(RESUME), targetRoles: roles });
  assert.equal(s.fit, 100); assert.equal(s.outlook, 'Fair', 'three keywords are too few for Good');
});

test('company text is not a requirement', () => {
  const r = readRequirements(`Acme helps teams with observability and Kubernetes security.\nWhat you’ll do\n• Run Terraform\nWhat we expect from you\n• 5+ years building Android apps\n• Kotlin\nWe share base pay for every role, and offers depend on skills, experience, SQL and many other factors that may vary from person to person.\nAdditional Information - We Take Care of Our People\n• Coaching and mentoring for everyone`);
  assert.deepEqual(r.map((x) => [x.kind, x.text]), [['duty', 'Run Terraform'], ['req', '5+ years building Android apps'], ['req', 'Kotlin']]);
});

const LONG = `SAM SAMPLE
Cloud Engineering Manager | Azure
Cary, NC | sam@example.com
SUMMARY
Cloud lead with 12 years in banking. Built platforms on Azure and Kubernetes. Cut costs with FinOps. Now seeking engineering manager roles. Based in Pune, India.
SKILLS
Mentoring, Coaching, Stakeholder communication, Microsoft Azure, Docker, Kubernetes
PROFESSIONAL EXPERIENCE
${['Associate Director — Lead Cloud Architect', 'Cloud Engineer', 'Build Engineer'].map((t, i) => `${t}   Jan ${2022 - 4 * i} - ${i ? `Dec ${2025 - 4 * i}` : 'Present'}\nExample Bank | Raleigh, NC\n${Array.from({ length: 7 }, (_, n) => `• Delivered Azure and Docker platform change number ${n} for a large group of banking teams, with written standards, reviews and a rollout that kept every service available to customers.`).join('\n')}`).join('\n')}
AWARDS
• Star Award, 2023
Personal AI & INNOVATION WORK
• Budget Helper: a small app for families
EDUCATION & CERTIFICATIONS
Master of Science, Computer Science • Bachelor of Technology, Computer Science
Azure Administrator Associate (2021) • Azure Solutions Architect Expert (2025)
`;
test('sections, headline and summary fit the job, and the PDF wastes no page', async () => {
  const p = textToProfile(LONG); assert.deepEqual(p.awards, ['Star Award, 2023']); assert.deepEqual(p.projects, ['Budget Helper: a small app for families']); assert.equal(p.education.length, 2); assert.equal(p.certifications.length, 2);
  const engineer = { id: 'j', title: 'Senior Cloud Engineer', employer: 'Acme', location: 'Raleigh, NC', description: 'Requirements:\n• Kubernetes' }; const [closest, , full] = buildVariants(p, engineer);
  assert.equal(closest.headline, 'Lead Cloud Architect'); assert.doesNotMatch(closest.summary, /seeking|Pune/); assert.equal(closest.warnings.length, 0); assert.equal(full.summary, p.summary); assert.equal(full.warnings.length, 2);
  assert.equal(buildVariants(p, { ...engineer, title: 'Cloud Engineering Manager' })[0].headline, p.headline); assert.deepEqual(closest.skills.slice(0, 3), ['Kubernetes', 'Microsoft Azure', 'Docker']);
  const pages = (await extractText(await getDocumentProxy(new Uint8Array(await resumePdf(p, closest))))).text; assert.ok(pages.length <= 2); if (pages.length === 2) assert.ok(pages[1].length > 300, 'the last page is not nearly empty');
});

test('a job link to a whole-list board brings its description', async (t) => {
  const real = globalThis.fetch; t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = async () => reply({ jobs: [{ id: 77, title: 'Cloud Engineer', location: { name: 'Cary, NC' }, absolute_url: 'https://job-boards.greenhouse.io/acme/jobs/77', content: '&lt;p&gt;Run Kubernetes&lt;/p&gt;' }] });
  const j = await readJobLink('https://job-boards.greenhouse.io/acme/jobs/77'); assert.match(j.description, /Run Kubernetes/); assert.equal(j.text, undefined);
});

test('a remote flag that the posting does not back up is pointed out', () => {
  const p = { ...textToProfile(RESUME), targetRoles: ['Cloud Engineer'], locations: ['Raleigh, NC'], remote: true }; const job = { title: 'Cloud Engineer', location: 'North Chicago, IL', remote: true, description: 'Requirements:\n• Kubernetes\n• Terraform\n• Python' };
  const warned = (j) => scoreJob(j, p).reasons.some((r) => /never mentions remote/.test(r));
  assert.ok(warned(job)); assert.ok(!warned({ ...job, description: `${job.description}\nThis is a remote role.` })); assert.ok(!warned({ ...job, location: 'Raleigh, NC' }));
});

test('email confirmation and password reset', async (t) => {
  const real = globalThis.fetch; const sent = []; const db = openDb(':memory:'); const set = { RESEND_API_KEY: 're_test', MAIL_FROM: 'Job Finder <hello@example.com>', APP_URL: 'https://jobs.example.com/' }; Object.assign(process.env, set);
  globalThis.fetch = async (u, i) => { assert.equal(String(u), 'https://api.resend.com/emails'); sent.push(JSON.parse(i.body)); return reply({ id: 'x' }); };
  const server = createApp(db).listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
  t.after(() => { globalThis.fetch = real; for (const k of Object.keys(set)) delete process.env[k]; server.close(); server.closeAllConnections(); db.close(); });
  const person = () => { let cookie = ''; return async (method, path, body) => { const r = await real(`http://127.0.0.1:${server.address().port}/api${path}`, { method, headers: { 'x-job-finder': '1', 'content-type': 'application/json', cookie, host: 'evil.example' }, body: body && JSON.stringify(body) }); if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]; return { status: r.status, ...(await r.json()) }; }; };
  const mailed = async (n) => { for (let i = 0; i < 100 && sent.length < n; i++) await new Promise((r) => setTimeout(r, 10)); assert.equal(sent.length, n); return sent.at(-1).text.match(/https:\/\/jobs\.example\.com\/#\/(confirm|reset)\/([\w-]{43})\n/); };
  const a = person(), b = person(); const email = 'pat@example.com', password = 'long enough pw';
  assert.equal((await a('POST', '/signup', { email, password })).status, 200); const confirm = await mailed(1); assert.equal(confirm[1], 'confirm'); assert.deepEqual(sent[0].to, [email]);
  assert.equal((await a('GET', '/profiles')).status, 403, 'nothing opens before the email is confirmed'); assert.equal((await a('GET', '/me')).user.confirmed, false);
  assert.equal((await b('POST', '/reset', { token: confirm[2], next: 'another long pw' })).status, 400, 'a confirm link can not reset');
  assert.equal((await b('POST', '/confirm', { token: confirm[2] })).status, 200); assert.equal((await b('POST', '/confirm', { token: confirm[2] })).status, 400, 'a link works once'); assert.equal((await a('GET', '/profiles')).status, 200);
  assert.deepEqual(await b('POST', '/forgot', { email: 'nobody@example.com' }), await b('POST', '/forgot', { email }), 'the answer does not reveal who has an account');
  const reset = await mailed(2); assert.equal(reset[1], 'reset'); assert.ok(!JSON.stringify(db.prepare('SELECT * FROM email_links').all()).includes(reset[2]), 'only a hash is stored');
  assert.equal((await b('POST', '/reset', { token: reset[2], next: 'short' })).status, 400); assert.equal((await b('POST', '/reset', { token: reset[2], next: 'a brand new pw' })).status, 200);
  assert.equal((await a('GET', '/profiles')).status, 401, 'older sign-ins end'); assert.equal((await b('GET', '/profiles')).status, 200); assert.equal((await a('POST', '/login', { email, password })).status, 401);
  await b('POST', '/forgot', { email }); const late = await mailed(3); db.exec('UPDATE email_links SET expires = 1'); assert.equal((await a('POST', '/reset', { token: late[2], next: 'a brand new pw' })).status, 400, 'old links stop working');
  await b('POST', '/forgot', { email }); await mailed(4); await b('POST', '/forgot', { email }); await new Promise((r) => setTimeout(r, 50)); assert.equal(sent.length, 4, 'at most three an hour');
});

test('job lists are shared for an hour', async (t) => {
  const dir = temp(t); const real = globalThis.fetch; let asked = 0; t.after(() => { globalThis.fetch = real; }); globalThis.fetch = async () => { asked++; return reply({ jobs: [asked] }); };
  keepFeeds(dir); const url = 'https://api.example.com/list'; await fetchFeed(url); assert.deepEqual(await fetchFeed(url), { jobs: [1] }); assert.equal(asked, 1);
  const file = join(dir, readdirSync(dir)[0]); writeFileSync(file, 'damaged'); assert.deepEqual(await fetchFeed(url), { jobs: [2] });
  utimesSync(file, 1, 1); assert.deepEqual(await fetchFeed(url), { jobs: [3] }); utimesSync(file, 1, 1); dropOldFeeds(); assert.equal(readdirSync(dir).length, 0);
});
