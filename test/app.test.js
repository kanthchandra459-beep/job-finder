import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { RESUME, POSTING, fakeBoards } from './fixtures.js';

const realFetch = globalThis.fetch; let server, base; delete process.env.ANTHROPIC_API_KEY; process.env.WORKDAY_GAP_MS = 1;
before(async () => { globalThis.fetch = async (u, i) => fakeBoards(u, i); server = createApp(openDb(':memory:')).listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}/api`; });
after(() => { globalThis.fetch = realFetch; server.close(); });

function browser() {
  let cookie = '';
  return async (method, path, body, headers = { 'x-job-finder': '1' }) => {
    const r = await realFetch(base + path, { method, headers: { ...headers, cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    return { status: r.status, type: r.headers.get('content-type'), data: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.arrayBuffer() };
  };
}

test('a whole search, from resume to sent application', async () => {
  const me = browser();
  assert.equal((await me('GET', '/profiles')).status, 401);
  assert.equal((await me('POST', '/signup', { email: 'a@example.com', password: 'short' })).status, 400);
  assert.equal((await me('POST', '/signup', { email: 'a@example.com', password: 'long enough pw' })).status, 200);
  const draft = (await me('POST', '/read-resume', { text: RESUME })).data.profile;
  const { id } = (await me('POST', '/profiles', { ...draft, targetRoles: ['DevOps Lead'], locations: ['Raleigh, NC'] })).data; const P = `/profiles/${id}`;

  await me('POST', `${P}/search`, {}); let s; do { await new Promise((r) => setTimeout(r, 30)); s = (await me('GET', `${P}/search`)).data; } while (s.running);
  const at = (k) => s.report.find((r) => r.id === k);
  assert.deepEqual([at('nc-state').read, at('nc-state').kept], [2, 1]); assert.equal(at('cloudbeds').kept, 1, 'the job in India is left out'); assert.match(at('torq').error, /503/, 'a failed source is reported'); assert.match(at('gohealth').error, /only lets people in/); assert.ok(!at('cvs'), 'sites that ask for a person are not searched');
  const places = (await me('GET', `${P}/sources`)).data; assert.ok(places.outside.some((o) => o.name === 'CVS Health' && o.url.endsWith('?q=devops'))); assert.ok(!places.outside.some((o) => /Oregon/.test(o.name))); assert.ok(!at('or-state'), 'other states are not searched');
  const jobs = (await me('GET', `${P}/jobs`)).data; assert.equal(jobs.length, 2); const top = jobs[0]; assert.equal(top.employer, 'State of North Carolina'); assert.equal(top.location, 'Raleigh, NC');

  const dash = async () => (await me('GET', `${P}/dashboard`)).data; let d = await dash();
  assert.equal(d.totals.good + d.totals.fair, jobs.filter((j) => ['Good', 'Fair'].includes(j.outlook)).length); assert.equal(d.best[0].id, top.id); assert.ok(d.lastSearch); assert.ok(d.gaps.some((g) => g.name === 'AWS' && g.n === 2)); assert.equal(d.totals.sent, 0);
  const a = (await me('POST', `${P}/jobs/${top.id}/tailor`, {})).data.id; const A = `${P}/applications/${a}`;
  assert.equal((await me('POST', `${A}/status`, { status: 'applied' })).status, 409, 'nothing counts as sent before approval');
  assert.equal((await me('POST', `${A}/approve`, { variant: 'lead' })).status, 400, 'approval needs a clear yes');
  assert.equal((await me('POST', `${A}/approve`, { variant: 'lead', confirm: true })).data.approved, true);
  d = await dash(); assert.match(d.todo[0].text, /Send your application to State of North Carolina/);
  const p = (await me('GET', P)).data; delete p.id; await me('PUT', P, { ...p, phone: '555' });
  const lapsed = (await me('GET', A)).data; assert.equal(lapsed.approved, false); assert.equal(lapsed.lapsed, true, 'a changed resume needs a new approval');
  assert.equal((await me('POST', `${A}/status`, { status: 'applied' })).status, 409);
  await me('POST', `${A}/approve`, { variant: 'lead', confirm: true }); assert.equal((await me('POST', `${A}/status`, { status: 'applied' })).data.status, 'applied');
  d = await dash(); assert.equal(d.totals.sent, 1); assert.equal(d.stages.find((x) => x.name === 'Applied').n, 1);
  assert.equal((await me('POST', `${P}/jobs/${top.id}/tailor`, {})).status, 409, 'a sent resume is kept');
  const pdf = await me('GET', `${A}/resume.pdf?v=lead`); assert.equal(pdf.type, 'application/pdf'); assert.equal(Buffer.from(pdf.data).subarray(0, 5).toString(), '%PDF-');

  const added = await me('POST', `${P}/jobs`, { title: 'Nurse', employer: 'Clinic', text: POSTING }); assert.equal(added.status, 200);

  const other = browser(); await other('POST', '/signup', { email: 'b@example.com', password: 'another long pw' });
  for (const x of [P, `${P}/dashboard`, `${P}/jobs`, A, `${A}/resume.pdf?v=lead`]) assert.equal((await other('GET', x)).status, 404, 'accounts can not see each other');
  assert.equal((await me('POST', '/logout', {}, {})).status, 403, 'requests from other sites are refused');
  const saved = (await me('GET', '/export')).data; assert.equal(saved.people[0].applications.length, 1); assert.equal((await other('GET', '/export')).data.people.length, 0);
  const phone = browser(); await phone('POST', '/login', { email: 'a@example.com', password: 'long enough pw' }); assert.equal((await phone('GET', P)).status, 200);
  assert.equal((await me('POST', '/password', { password: 'wrong', next: 'a brand new pw' })).status, 403); assert.equal((await me('POST', '/password', { password: 'long enough pw', next: 'a brand new pw' })).status, 200);
  assert.equal((await phone('GET', P)).status, 401, 'a new password signs out other devices'); assert.equal((await me('GET', P)).status, 200);
  assert.equal((await me('DELETE', '/me', { password: 'wrong' })).status, 403); assert.equal((await me('DELETE', '/me', { password: 'a brand new pw' })).status, 200);
  assert.equal((await me('POST', '/login', { email: 'a@example.com', password: 'a brand new pw' })).status, 401);
  let last; for (let i = 0; i < 11; i++) last = await me('POST', '/login', { email: 'b@example.com', password: 'guess' }); assert.equal(last.status, 429, 'guessing is stopped');
});
