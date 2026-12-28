import test from 'node:test';
import assert from 'node:assert/strict';
import { textToProfile, fileToText } from '../src/resume.js';
import { scoreJob, titleRelevance, locationFit, statesIn } from '../src/match.js';
import { findSkills } from '../src/skills.js';
import { buildVariants, applyAiWording, unsupported, resumeText } from '../src/tailor.js';
import { resumePdf } from '../src/pdf.js';
import { detectBoard } from '../src/sources/boards.js';
import { readPostings } from '../src/sources/page.js';
import { isPublicAddress, fetchPage } from '../src/net.js';
import { RESUME, POSTING } from './fixtures.js';

const person = () => ({ ...textToProfile(RESUME), locations: ['Raleigh, NC'], remote: true });
const job = { id: 'j', title: 'DevOps Lead', employer: 'Acme', location: 'Raleigh, NC', description: POSTING, applyUrl: 'https://example.com' };
const row = (s, re) => s.requirements.find((r) => re.test(r.text));

test('reads a resume into a profile', () => {
  const p = person();
  assert.equal(p.name, 'Priya Sample'); assert.equal(p.email, 'priya@example.com'); assert.equal(p.location, 'Cary, NC'); assert.equal(p.teamSize, 5);
  assert.deepEqual(p.jobs.map((j) => [j.title, j.company, j.location, j.start, j.end, j.bullets.length]), [
    ['DevOps Engineer Lead', 'Example Insurance Co', 'Raleigh, NC', 'Mar 2021', 'Present', 4], ['Cloud Engineer', 'Sample Health Systems', 'Durham, NC', 'Jun 2017', 'Feb 2021', 2]]);
  assert.match(p.jobs[0].bullets[2], /Azure DevOps and standardising Terraform modules\.$/);
  assert.equal(p.awards.length, 2); assert.deepEqual(p.education, ['B.Tech, Computer Science, 2016']);
});

test('scores each requirement with evidence', () => {
  const s = scoreJob(job, person());
  assert.equal(row(s, /7\+ years/).match, 'yes'); assert.equal(row(s, /Strong Terraform/).match, 'yes'); assert.match(row(s, /Strong Terraform/).evidence[0].text, /Terraform|Kubernetes/);
  assert.equal(row(s, /Bachelor/).match, 'yes'); assert.equal(row(s, /Snowflake/).match, 'no'); assert.equal(row(s, /Python/).kind, 'pref');
  assert.equal(row(s, /mugs/), undefined, 'benefits are not requirements'); assert.ok(s.fit > 60 && s.fit < 100); assert.deepEqual(s.skills.missing, ['AWS', 'Snowflake']);
});

test('visa terms only rule out people who need sponsorship', () => {
  assert.equal(scoreJob(job, { ...person(), sponsorship: 'yes' }).outlook, 'Ruled out');
  const no = scoreJob(job, { ...person(), sponsorship: 'no' }); assert.notEqual(no.outlook, 'Ruled out'); assert.match(no.terms[0].quote, /unable to sponsor/);
});

test('skills need whole words and the right capitals', () => {
  assert.deepEqual(findSkills('We excel at teamwork and react quickly to java scripts'), ['Java']);
  assert.deepEqual(findSkills('Excel, React and k8s'), ['Kubernetes', 'React', 'Excel']); assert.ok(!findSkills('JavaScript').includes('Java')); assert.ok(findSkills('C++ and C#').includes('C++'));
});

test('titles and places', () => {
  assert.ok(titleRelevance('Sr. Site Reliability Engineer', ['DevOps Lead']) >= 0.5); assert.equal(titleRelevance('Mechanical Engineer', ['DevOps Engineer']), 0); assert.ok(titleRelevance('Registered Nurse II', ['Registered Nurse']) >= 0.9);
  assert.ok(titleRelevance('Data Science Lead, Cloud Growth', ['DevOps Lead']) < 0.6); assert.equal(titleRelevance('DevOps Intern', ['DevOps Lead']), 0);
  const p = person(); const at = (location, remote) => locationFit({ title: '', location, remote }, p);
  assert.equal(at('Raleigh, NC'), 'yes'); assert.equal(at('Charlotte, North Carolina'), 'near'); assert.equal(at('Austin, TX'), 'no'); assert.equal(at('Remote - US'), 'yes'); assert.equal(at('Remote - India'), 'no'); assert.equal(at('3 Locations'), 'maybe');
  assert.deepEqual(statesIn('Washington, DC'), ['DC']); assert.deepEqual(statesIn('Charleston, West Virginia'), ['WV']);
});

test('variations only use what the person wrote', () => {
  const p = person(); const [closest, lead, full] = buildVariants(p, job); const mine = new Set(p.jobs.flatMap((j) => j.bullets));
  for (const v of [closest, lead, full]) for (const j of v.jobs) for (const b of j.bullets) assert.ok(mine.has(b.text));
  assert.notEqual(closest.jobs[0].bullets[0].text, p.jobs[0].bullets[0]); assert.match(lead.jobs[0].bullets[0].text, /team of 5/); assert.ok(lead.awardsFirst);
  assert.equal(full.jobs.flatMap((j) => j.bullets).length, mine.size); assert.ok(!/Snowflake/.test(resumeText(closest))); assert.ok(closest.changes.some((c) => c.kind === 'moved'));
});

test('AI wording that adds facts is refused', () => {
  const p = person(); const src = p.jobs[0].bullets[1];
  assert.equal(unsupported('Led 5 engineers delivering CI/CD pipelines for 40 applications.', src, RESUME), '');
  assert.match(unsupported('Led a team of 15 engineers.', src, RESUME), /number 15/); assert.match(unsupported('Led 5 engineers on Snowflake.', src, RESUME), /Snowflake/); assert.match(unsupported('Led 5 engineers at Globex.', src, RESUME), /Globex/);
  const ai = { variants: [{ key: 'closest', summary: 'DevOps lead with 9 years in enterprise IT.', jobs: [{ job: 0, bullets: [{ from: [1], text: 'Led 5 engineers delivering CI/CD for 40 applications.' }, { from: [2], text: 'Cut release time by 90%.' }, { from: [99], text: 'Invented.' }] }] }] };
  const [v] = applyAiWording(p, job, buildVariants(p, job), ai); const t = resumeText(v);
  assert.match(t, /Led 5 engineers delivering/); assert.ok(!/90%|Invented/.test(t)); assert.match(t, /Cut release time by 60%/); assert.equal(v.rejected.length, 1);
});

test('PDF has readable text, including other alphabets', async () => {
  const p = person(); const v = buildVariants(p, job)[0]; const back = textToProfile(await fileToText(await resumePdf(p, v)));
  assert.equal(back.name, 'Priya Sample'); assert.deepEqual(back.jobs.map((j) => j.bullets.length), v.jobs.map((j) => j.bullets.length));
  assert.match(await fileToText(await resumePdf({ ...p, name: 'Łukasz Żółć' }, v)), /Łukasz Żółć/);
});

test('finds the job board behind an address or page', () => {
  assert.deepEqual(detectBoard('https://nc.wd108.myworkdayjobs.com/en-US/NC_Careers/job/x'), { kind: 'workday', tenant: 'nc', shard: 'wd108', site: 'NC_Careers' });
  assert.deepEqual(detectBoard('<script src="https://boards.greenhouse.io/embed/job_board/js?for=acme"></script>'), { kind: 'greenhouse', slug: 'acme' });
  assert.deepEqual(detectBoard('https://jobs.lever.co/acme/123'), { kind: 'lever', slug: 'acme' }); assert.equal(detectBoard('https://example.com/careers'), null);
  const jobs = readPostings('<script type="application/ld+json">{"@graph":[{"@type":"JobPosting","title":"Nurse &amp; Educator","url":"javascript:alert(1)","description":"<p>Hi</p>","jobLocation":{"address":{"addressLocality":"Cary","addressRegion":"NC"}}}]}</script>', 'https://a.example/jobs');
  assert.equal(jobs[0].title, 'Nurse & Educator'); assert.equal(jobs[0].location, 'Cary, NC'); assert.equal(jobs[0].url, 'https://a.example/jobs');
});

test('careers pages can not point at private networks', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '192.168.1.1', '::1', 'fd00::1', '::ffff:10.0.0.1', '64:ff9b::a00:1']) assert.equal(isPublicAddress(ip), false, ip);
  assert.ok(isPublicAddress('8.8.8.8')); assert.ok(isPublicAddress('2606:4700::1111'));
  await assert.rejects(fetchPage('https://169.254.169.254/')); await assert.rejects(fetchPage('https://localhost/')); await assert.rejects(fetchPage('http://example.com/')); await assert.rejects(fetchPage('https://[::1]/'));
});
