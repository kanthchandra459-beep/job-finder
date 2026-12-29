// Reads a resume file into a profile. The result is a first draft that the person checks.
import { Worker } from 'node:worker_threads';
import { findSkills } from './skills.js';
import { statesIn } from './match.js';
import { emptyProfile, Profile } from './profile.js';

// The unpacked size a Word file declares, so one that would fill the memory is refused.
function unpackedSize(buf) {
  let total = 0;
  for (let i = buf.indexOf('PK\x01\x02'); i >= 0 && i + 28 <= buf.length; i = buf.indexOf('PK\x01\x02', i + 4)) total += buf.readUInt32LE(i + 24);
  return total;
}

export async function fileToText(buf) {
  const zip = buf.subarray(0, 2).toString() === 'PK';
  if (zip && unpackedSize(buf) > 60_000_000) throw new Error('This Word file is too large to read.');
  if (zip || buf.subarray(0, 5).toString() === '%PDF-') return inThread(buf);
  const text = buf.toString('utf8');
  if (text.includes('\u0000') || text.includes('\ufffd')) throw new Error('Use a PDF, Word (.docx) or plain text file.');
  return text;
}

function inThread(buf) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./read-file.js', import.meta.url), { workerData: buf, resourceLimits: { maxOldGenerationSizeMb: 256 }, stdout: true, stderr: true });
    const timer = setTimeout(() => { w.terminate(); reject(new Error('This file took too long to read. Save it as a new PDF or Word file and try again.')); }, 20000);
    const end = (fn, x) => { clearTimeout(timer); w.terminate(); fn(x); };
    w.on('message', (m) => (m.error ? end(reject, new Error(m.error)) : end(resolve, m.text)));
    w.on('error', (e) => end(reject, e)); w.on('exit', () => end(reject, new Error('This file could not be read.')));
  });
}

const SECTIONS = [
  ['summary', /^(executive |professional |career )?(summary|profile|objective|overview)( of qualifications)?$|^about( me)?$/i],
  ['jobs', /^(professional |work |career |relevant |employment )*(experience|history|employment)( details| history)?$/i],
  ['skills', /skills|competenc|technical breadth|technolog|areas of expertise|core strengths|^expertise$|tools/i],
  ['awards', /award|honou?r|recognition|achievement|accomplishment/i],
  ['certifications', /certificat|licen[sc]/i], ['education', /education|academic/i], ['projects', /projects|publications|volunteer|portfolio/i], ['other', /languages|interests|references|additional/i],
];
const MON = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';
const DATE = `(?:${MON}[ ,']*(?:19|20)\\d\\d|\\d{1,2}/(?:19|20)\\d\\d|(?:19|20)\\d\\d)`;
const RANGE = new RegExp(`\\(?(${DATE})\\s*(?:-|–|—|to|until)\\s*(${DATE}|present|current|now|till date)\\)?`, 'i');
const BULLET = /^[•▪●◦■*\-–‣o✔➢]\s+/;
const COMPANYISH = /\b(inc|llc|ltd|corp|corporation|company|university|hospital|health|bank|services|group|solutions|technologies|via|systems|department|county|state of)\b|\|/i;
const ROLE = /\b(engineer|manager|director|lead|analyst|developer|architect|nurse|specialist|coordinator|administrator|consultant|assistant|associate|supervisor|officer|technician|teacher|accountant|representative|intern|head|president|designer|scientist|clerk|driver|therapist)\b/i;

export function textToProfile(text) {
  const p = emptyProfile();
  const lines = text.replace(/[\u200b\ufeff]/g, '').replace(/\r/g, '').split('\n').map((l) => l.replace(/\t/g, '   ').trim()).filter(Boolean);
  p.email = text.match(/(?<![\w.+-])[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,4}/)?.[0] || '';
  p.phone = lines.slice(0, 12).join('\n').match(/(?:\+?\d{1,3}[ .-]?)?(?:\(\d{3}\)|\d{3})[ .-]?\d{3}[ .-]?\d{4}/)?.[0] || '';
  p.links = [...new Set(text.match(/(?:https?:\/\/|www\.|linkedin\.com\/|github\.com\/)[^\s|,;)]+/gi) || [])].slice(0, 5);
  const blocks = { top: [] }; let at = 'top';
  for (const l of lines) {
    const bare = l.replace(/[:_]+$/, '').trim();
    const head = !BULLET.test(l) && bare.length < 55 && !/[|@,.]/.test(bare) && !RANGE.test(bare) && bare.split(/\s+/).length <= 6
      && (bare === bare.toUpperCase() || l.endsWith(':') || bare.split(' ').length <= 3) && SECTIONS.find(([, re]) => re.test(bare));
    // A heading in capitals that isn't known, such as "AI INNOVATION", starts a section of its own.
    const named = !head && at !== 'top' && at !== 'jobs' && !BULLET.test(l) && bare.length > 12 && bare.length < 55 && /^[A-Z][A-Za-z &/-]+$/.test(bare) && /[A-Z]{4,} |[A-Z] [A-Z]{4,}/.test(bare) && bare.replace(/[^A-Z]/g, '').length > 0.7 * bare.replace(/[^A-Za-z]/g, '').length;
    if (head) { at = head[0]; blocks[at] ||= []; } else if (named) { at = 'projects'; blocks[at] ||= []; } else blocks[at].push(l);
  }
  const contact = (l) => l.includes('@') || /linkedin|github|https?:/i.test(l) || /\d{3}[ .)-]*\d{3}[ .-]*\d{4}/.test(l);
  const top = blocks.top;
  p.name = (top[0] || '').split(/ {3,}|\|/)[0].trim().slice(0, 100);
  if (p.name && p.name === p.name.toUpperCase()) p.name = p.name.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (c) => c.toUpperCase());
  p.location = top.slice(0, 8).join(' | ').split(/[|•·]| {3,}/).map((x) => x.trim()).find((x) => /^[A-Z][A-Za-z. ]+, *[A-Z][A-Za-z ]+(?: \d{5})?(?:, *[A-Z][A-Za-z. ]+)?$/.test(x)) || '';
  p.headline = top.slice(1).filter((l) => !contact(l) && l !== p.location).slice(0, 2).join(' ').slice(0, 240);
  p.summary = unwrap(blocks.summary || []).join(' ').slice(0, 3900);
  p.skills = readSkills(blocks.skills || [], text);
  p.jobs = readJobs(blocks.jobs || []);
  p.projects = unwrap(blocks.projects || []).map((x) => x.slice(0, 890));
  p.awards = unwrap(blocks.awards || []).map((x) => x.slice(0, 590));
  // These two often share one heading, so each line is placed by what it says.
  for (const l of [...(blocks.certifications || []), ...(blocks.education || [])].flatMap((x) => x.replace(BULLET, '').split(/\s+[•▪●·|]\s+(?=[A-Z])/))) {
    const x = l.replace(BULLET, '').replace(/^(education|certifications?|licen[sc]es?)\s*:\s*/i, '').trim().slice(0, 290); if (!x) continue;
    const isDegree = /\b(bachelor|master|associate of|doctor|ph\.?d|b\.?tech|m\.?tech|b\.?s\.?|m\.?s\.?|b\.?a\.?|b\.?e\.?|mba|diploma|university|college|gpa)\b/i.test(x);
    p[isDegree ? 'education' : 'certifications'].push(x);
  }
  if (!p.jobs.length && RANGE.test(text)) p.jobs = readJobs(lines);
  const parts = (p.jobs[0]?.title || '').split(/[,|–—]| - /).map((x) => x.trim()).filter(Boolean);
  p.targetRoles = parts.sort((a, b) => ROLE.test(b) - ROLE.test(a) || b.split(' ').length - a.split(' ').length).slice(0, 1);
  if (statesIn(p.location).length) p.locations = [p.location.replace(/ \d{5}$/, '')];
  const team = text.match(/\bteam of (?:about |over |around )?(\d{1,4})\b/i) || text.match(/\b(\d{1,4})\+? direct reports/i);
  if (team) p.teamSize = Number(team[1]);
  // A messy file must still give a draft, so anything past the profile's limits is cut.
  const cut = (list, len, n) => list.map((x) => x.slice(0, len).trim()).slice(0, n);
  Object.assign(p, { headline: p.headline.slice(0, 240), email: p.email.slice(0, 200), location: p.location.slice(0, 120), links: cut(p.links, 290, 5), awards: cut(p.awards, 590, 40), projects: cut(p.projects, 890, 30), certifications: cut(p.certifications, 290, 40), education: cut(p.education, 290, 20), targetRoles: cut(p.targetRoles, 110, 10), locations: cut(p.locations, 110, 10) });
  p.jobs = p.jobs.slice(0, 30).map((j) => ({ ...j, title: j.title.slice(0, 190), company: j.company.slice(0, 190), location: j.location.slice(0, 140), bullets: cut(j.bullets, 1490, 40) }));
  return Profile.parse(p);
}

// Joins wrapped lines back into whole bullets or paragraphs.
function unwrap(lines) {
  const out = []; const anyBullets = lines.some((l) => BULLET.test(l));
  for (const l of lines) {
    if (BULLET.test(l)) out.push(l.replace(BULLET, ''));
    else if (out.length && (anyBullets || out.at(-1).length > 70 && !/[.;:]$/.test(out.at(-1)))) out[out.length - 1] = glue(out.at(-1), l);
    else out.push(l);
  }
  return out.map((x) => x.replace(/ {2,}/g, ' ').trim()).filter(Boolean);
}
const glue = (a, b) => (/\w-$/.test(a) ? a + b : `${a} ${b}`);

function readSkills(lines, text) {
  const out = [];
  for (const l of unwrap(lines)) {
    for (const part of l.replace(/^[^:]{2,45}:\s*/, '').replace(/[()]/g, ',').split(/[,;|•·]| — /)) {
      const x = part.trim().replace(/\.$/, '');
      if (x && x.length <= 48 && x.split(' ').length <= 6) out.push(x);
    }
  }
  if (!out.length) out.push(...findSkills(text)); // no skills section: suggest what the text names, for the person to check
  const seen = new Set();
  return out.filter((x) => !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase())).slice(0, 120);
}

function readJobs(lines) {
  const jobs = []; let pending = [], cur = null, headed = false;
  for (const l of lines) {
    const m = l.match(RANGE);
    if (m && !BULLET.test(l) && l.length < 200) {
      const rest = l.replace(m[0], '').replace(/[\s|,–—()-]+$/, '').replace(/^[\s|,–—-]+/, '').trim();
      cur = { title: '', company: '', location: '', start: m[1], end: m[2], bullets: [], head: [...pending, rest].filter(Boolean) };
      jobs.push(cur); pending = []; headed = true; continue;
    }
    if (BULLET.test(l)) {
      if (pending.length && cur) { cur.bullets.push(...pending); pending = []; }
      headed = false; cur?.bullets.push(l.replace(BULLET, '')); continue;
    }
    if (headed && cur && cur.head.length < 3 && l.length < 110 && !/[.]$/.test(l)) { cur.head.push(l); if (cur.head.length >= 2) headed = false; continue; }
    const next = lines.slice(lines.indexOf(l) + 1, lines.indexOf(l) + 3);
    const startsJob = l.length < 110 && !/[.;,]$/.test(l) && /^[A-Z]/.test(l) && next.some((n) => RANGE.test(n) && !BULLET.test(n)) && (ROLE.test(l) || COMPANYISH.test(l));
    if (startsJob) { pending.push(l); headed = false; continue; }
    headed = false;
    if (!cur) continue;
    if (cur.bullets.length && !/[.;:]$/.test(cur.bullets.at(-1))) cur.bullets[cur.bullets.length - 1] = glue(cur.bullets.at(-1), l);
    else cur.bullets.push(l);
  }
  return jobs.map(({ head, ...j }) => {
    let bits = head.flatMap((h) => h.split(/ {3,}|\s\|\s/)).map((x) => x.replace(/^[\s|,]+|[\s|,]+$/g, '').trim()).filter(Boolean);
    if (bits.length === 1) bits = bits[0].split(/ at |, | [–—-] /).map((x) => x.trim());
    const place = bits.findIndex((b, i) => i > 0 && !ROLE.test(b) && (/^[A-Z][\w. ]+, *[A-Z]{2}\b/.test(b) || /^remote$/i.test(b)));
    if (place > 0) j.location = bits.splice(place, 1)[0];
    const role = bits.findIndex((b) => ROLE.test(b) && !/\b(llc|inc|ltd|corp|via)\b/i.test(b));
    j.title = (role >= 0 ? bits.splice(role, 1)[0] : bits.shift()) || ''; j.company = bits.join(', ');
    j.bullets = j.bullets.map((b) => b.replace(/ {2,}/g, ' ').trim()).filter((b) => b.length > 3);
    return j;
  });
}
