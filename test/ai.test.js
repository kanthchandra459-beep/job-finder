import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { textToProfile } from '../src/resume.js';
import { verify } from '../src/judge.js';
import { scoreJob } from '../src/match.js';
import { cost } from '../src/ai.js';
import { RESUME, POSTING, fakeBoards, fakeClaude, claude } from './fixtures.js';

const realFetch = globalThis.fetch; let server, base, db; delete process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_BASE_URL; process.env.WORKDAY_GAP_MS = 1;
const KEY = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz-WXYZ';
before(async () => { globalThis.fetch = async (u, i) => (String(u).includes('api.anthropic.com') ? fakeClaude(u, i) : fakeBoards(u, i)); db = openDb(':memory:'); server = createApp(db).listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}/api`; });
after(() => { globalThis.fetch = realFetch; server.close(); });
beforeEach(() => Object.assign(claude, { calls: [], stop: 'end_turn', status: 200, fail: '' }));

async function person(email) {
  let cookie = '';
  const me = async (method, path, body) => {
    const r = await realFetch(base + path, { method, headers: { 'x-job-finder': '1', cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
    const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0]; return { status: r.status, data: await r.json() };
  };
  await me('POST', '/signup', { email, password: 'long enough pw' });
  const profile = { ...textToProfile(RESUME), targetRoles: ['DevOps Lead'], locations: ['Raleigh, NC'] }; const P = `/profiles/${(await me('POST', '/profiles', profile)).data.id}`;
  const add = async (n = '') => (await me('POST', `${P}/jobs`, { title: `DevOps Lead${n}`, employer: 'Clinic', text: `${POSTING}${n}` })).data.id;
  return { me, P, add, profile };
}
const settle = async (me, path) => { let s; do { await new Promise((r) => setTimeout(r, 20)); s = (await me('GET', path)).data; } while (s.running); return s; };

test('an answer counts only with a real quote and real proof', () => {
  const p = textToProfile(RESUME); const job = { title: 'DevOps Lead', description: 'Requirements:\n• 12+ years running   cloud platforms\n• Kubernetes\n• Travel monthly' };
  const r = (quote, match, proof) => ({ quote, kind: 'req', match, proof, note: '' });
  const v = verify(p, job, { role: 'same', requirements: [r('12+ years running cloud platforms', 'yes', [1]), r('Kubernetes', 'yes', []), r('kubernetes', 'yes', [1]), r('Travel monthly', 'check', []), r('Oracle', 'yes', [1])] });
  assert.deepEqual(v.requirements.map((x) => [x.text, x.match]), [['12+ years running cloud platforms', 'partly'], ['Kubernetes', 'no'], ['Travel monthly', 'check']]);
  assert.throws(() => verify(p, job, { role: 'same', requirements: [r('Oracle', 'yes', [1]), r('Java', 'yes', [1]), r('Kubernetes', 'yes', [1])] }), /did not match/);
  const all = { role: 'different', requirements: ['a', 'b', 'c'].map((text) => ({ text, kind: 'req', match: 'yes', score: 1, evidence: [] })) };
  assert.equal(scoreJob(job, p, all).fit, 100); assert.equal(scoreJob(job, p, all).outlook, 'Low', 'another kind of work is never a good match');
  assert.equal(cost('claude-opus-5-6', { input_tokens: 1e6, output_tokens: 1e6 }), 24);
});

test('the key is checked, kept secret and used only for its owner', async () => {
  const { me, P, add } = await person('a@example.com'); const job = await add();
  assert.equal((await me('POST', `${P}/jobs/${job}/check`, {})).status, 400, 'no key yet');
  assert.match((await me('PUT', '/ai', { key: 'hello', monthly: 5, auto: 10 })).data.error, /does not look like/);
  assert.match((await me('PUT', '/ai', { key: `${KEY}bad`, monthly: 5, auto: 10 })).data.error, /did not accept/);
  assert.equal((await me('GET', '/me')).data.ai, false);
  const saved = await me('PUT', '/ai', { key: KEY, monthly: 5, auto: 0 }); assert.deepEqual(saved.data, { on: true, own: true, ending: 'WXYZ', monthly: 5, auto: 0, spent: 0 });

  assert.equal((await me('POST', `${P}/jobs/${job}/check`, {})).status, 200); assert.equal(claude.calls[0].key, KEY);
  const sent = JSON.stringify(claude.calls[0].body); for (const x of ['Priya', 'priya@example.com', '555-0142']) assert.ok(!sent.includes(x), `${x} stays here`);
  const { score } = (await me('GET', `${P}/jobs/${job}`)).data; const row = (re) => score.requirements.find((r) => re.test(r.text));
  assert.equal(score.ai, true); assert.equal(row(/Strong Terraform/).evidence.length, 2); assert.match(row(/Lead a team/).evidence[0].text, /^Led a team of 5/);
  assert.equal(row(/Snowflake/).match, 'no', 'a match without real proof is not counted'); assert.equal(row(/Rust/), undefined, 'an invented requirement is dropped');
  assert.deepEqual(score.skills.missing, ['Snowflake'], 'AWS is met by "Azure or AWS"'); assert.equal((await me('GET', `${P}/jobs`)).data[0].fit, score.fit);
  assert.equal((await me('GET', '/ai')).data.spent.toFixed(3), '0.074');

  const p = (await me('GET', P)).data; delete p.id; await me('PUT', P, { ...p, phone: '1' }); assert.equal((await me('GET', `${P}/jobs/${job}`)).data.score.ai, true);
  await me('PUT', P, { ...p, skills: [...p.skills, 'Snowflake'] }); const old = (await me('GET', `${P}/jobs/${job}`)).data; assert.equal(old.score.ai, false); assert.equal(old.outdated, true, 'a changed profile needs a new check');

  for (const x of ['/export', '/ai', '/me']) assert.ok(!JSON.stringify((await me('GET', x)).data).includes(KEY), `${x} never shows the key`);
  const other = await person('b@example.com'); assert.equal((await other.me('GET', '/me')).data.ai, false); assert.equal((await other.me('POST', `${P}/jobs/${job}/check`, {})).status, 404);
  assert.equal((await me('DELETE', '/ai')).data.on, false); assert.equal((await me('POST', `${P}/jobs/${job}/check`, {})).status, 400);
});

test('a resume is read at once, and AI is asked only when wanted', async () => {
  const { me } = await person('r@example.com'); await me('PUT', '/ai', { key: KEY, monthly: 5, auto: 0 });
  const quick = (await me('POST', '/read-resume', { text: RESUME })).data; assert.equal(quick.ai, false); assert.equal(quick.profile.jobs.length, 2); assert.equal(claude.calls.length, 0);
  const slow = (await me('POST', '/read-resume?ai=1', { text: RESUME })).data; assert.equal(claude.calls.length, 1); assert.equal(slow.ai, false); assert.ok(slow.note); assert.equal(slow.profile.jobs.length, 2, 'a failed AI reading still gives the draft');
  assert.deepEqual(textToProfile('Pat Doe\nSkills\nCloud: Azure (AKS, Key Vault), Linux').skills, ['Azure', 'AKS', 'Key Vault', 'Linux']);
});

test('checking many jobs stops at the limit and when Claude refuses the account', async () => {
  const { me, P, add } = await person('c@example.com'); for (let i = 0; i < 6; i++) await add(` ${i}`); await me('PUT', '/ai', { key: KEY, monthly: 1, auto: 0 });
  claude.status = 400; claude.fail = 'Your credit balance is too low'; await me('POST', `${P}/check`, { count: 10 }); let c = await settle(me, `${P}/check`);
  assert.match(c.error, /no credit left/); assert.equal(claude.calls.length, 1, 'it does not keep asking');
  claude.status = 200; claude.stop = 'refusal'; const job = (await me('GET', `${P}/jobs`)).data[0].id; assert.equal((await me('POST', `${P}/jobs/${job}/check`, {})).status, 502); assert.ok((await me('GET', '/ai')).data.spent > 0, 'an unusable answer still counts');
  claude.stop = 'end_turn'; db.prepare('UPDATE ai_spend SET usd = 0.9').run(); await me('POST', `${P}/check`, { count: 10 }); c = await settle(me, `${P}/check`);
  assert.match(c.error, /limit is reached/); assert.ok(c.checked >= 2 && c.checked < 6); assert.equal((await me('POST', `${P}/jobs/${job}/check`, {})).status, 429);
});

test('a search is followed by the AI check that was asked for', async () => {
  const { me, P } = await person('d@example.com'); await me('PUT', '/ai', { key: KEY, monthly: 5, auto: 10 });
  await me('POST', `${P}/search`, {}); await settle(me, `${P}/search`); const c = await settle(me, `${P}/check`); assert.equal(c.total, 2);
  const jobs = (await me('GET', `${P}/jobs`)).data; assert.equal(jobs.find((j) => j.employer === 'State of North Carolina').ai, true);
  assert.equal(jobs.find((j) => j.employer !== 'State of North Carolina').ai, false, 'an answer about another posting is refused'); assert.equal(c.failed, 1);
});
