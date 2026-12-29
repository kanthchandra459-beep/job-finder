// Builds resume variations for one posting. Facts only come from the profile: the rules
// choose and order what is already there, and AI wording is checked line by line.
import { createHash } from 'node:crypto';
import { findSkills, hasSkill } from './skills.js';
import { profileText, profileSkills, scoreJob, statesIn, totalYears } from './match.js';
import { words } from './text.js';

const LEADS = /\b(led|lead|manag\w+|mentor\w*|supervis\w+|direct(?:ed|ing)|own(?:ed|s)?|oversaw|hir(?:ed|ing)|coach\w*|team|stakeholder\w*|budget\w*|vendor\w*|deliver(?:y|ed)|governance)\b/gi;
const STOP = new Set('the and for with from that this into our your you will have has are was were who all any can new using use across within work working team including other such their its per more than'.split(' '));

export const VARIANTS = [
  { key: 'closest', name: 'Closest match', use: 'The usual choice. The most relevant work comes first and weaker lines are cut.' },
  { key: 'lead', name: 'Leadership first', use: 'For lead, manager and delivery roles. People, ownership and awards come first.' },
  { key: 'full', name: 'Full detail', use: 'Keeps every line. For government forms and employers who want complete history.' },
];

// ---------- Lines that work against this job ----------
const MANAGES = /\b(manager|management|director|head of|vp|vice president|leadership)\b/i; const DOES = /\b(engineer|architect|developer|administrator|analyst|sre|specialist|consultant|technician|nurse|accountant)\b/i;
const managerJob = (title) => /\b(manager|director|head|vp|vice president|chief|supervisor)\b/i.test(title);
const AIM = /\b(seeking|targeting|aspiring|pursuing|positioned (?:to|for)|looking (?:for|to)|ready to (?:lead|step)|open to|transition(?:ing)? (?:in)?to|next role)\b/i;
const sentences = (t) => (t.match(/[^.!?]+(?:\.(?=\S)[^.!?]*)*[.!?]*\s*/g) || []).map((s) => s.trim()).filter(Boolean);
const PLACE = /\b(?:based|located|living|residing) (?:in|at)\b/i;
function clash(line, job) {
  if (AIM.test(line) && MANAGES.test(line) && !managerJob(job.title)) return 'It says the aim is a management role, and this job is not one.';
  if (AIM.test(line) && !MANAGES.test(line) && DOES.test(line) && managerJob(job.title)) return 'It says the aim is a hands-on role, and this job is a management one.';
  if (PLACE.test(line)) {
    const mine = statesIn(line), theirs = statesIn(job.location || '');
    if (theirs.length ? !mine.some((s) => theirs.includes(s)) : !mine.length) return `It gives a location, and the job says ${job.location || 'nothing about where it is'}.`;
  }
  return '';
}
// A management headline on an engineer's application, or the other way round, gives way to a title the person has held.
function headlineFor(p, job) {
  const own = p.headline || p.jobs[0]?.title || ''; const lead = own.split(/[|,•]/)[0]; const wantsManager = managerJob(job.title);
  if (wantsManager ? managerJob(lead) || !DOES.test(lead) : !managerJob(lead)) return own;
  const held = p.jobs.slice(0, 3).flatMap((j) => j.title.split(/\s[—–|-]\s|[,|]/)).map((t) => t.trim()).filter(Boolean);
  return held.find((t) => (wantsManager ? managerJob(t) : DOES.test(t) && !managerJob(t))) || own;
}
const SOFT = /\b(mentor\w*|coach\w*|communicat\w*|leadership|team\w*|onboarding|ramp-up|capability|stakeholder\w*|collaborat\w*|hiring|interpersonal|problem.solving|performance)\b/i;

const contentWords = (t) => new Set(words(t).filter((w) => w.length > 3 && !STOP.has(w)));

export function buildVariants(p, job) {
  const score = scoreJob(job, p); const wanted = score.skills.wanted; const jobWords = contentWords(`${job.title} ${job.description}`);
  const relevance = (t) => 3 * wanted.filter((s) => hasSkill(t, s)).length + Math.min(3, [...contentWords(t)].filter((w) => jobWords.has(w)).length * 0.4) + (/\d/.test(t) ? 0.8 : 0);
  const leadership = (t) => (t.match(LEADS) || []).length * 2 + (/\bteam of \d+|direct reports/i.test(t) ? 4 : 0);
  return VARIANTS.map((v) => {
    const rank = (t) => relevance(t) * (v.key === 'lead' ? 0.4 : 1) + (v.key === 'lead' ? leadership(t) : 0);
    const covered = new Set();
    const jobs = p.jobs.map((j, ji) => {
      const sorted = j.bullets.map((text, i) => ({ text, src: [`${ji}.${i}`], r: rank(text), i })).sort((a, b) => b.r - a.r || a.i - b.i);
      let keep = sorted;
      if (v.key !== 'full') {
        const max = ji === 0 ? 7 : ji === 1 ? 6 : ji === 2 ? 4 : 2;
        keep = sorted.filter((b, n) => n < max || wanted.some((s) => !covered.has(s) && hasSkill(b.text, s))); // never cut the only proof of a wanted skill
      }
      for (const b of keep) for (const s of wanted) if (hasSkill(b.text, s)) covered.add(s);
      return { title: j.title, company: j.company, location: j.location, start: j.start, end: j.end, bullets: keep.map(({ text, src }) => ({ text, src })) };
    });
    // Skills the posting names come first, then technical ones the work history backs up.
    const worked = p.jobs.flatMap((j) => [j.title, ...j.bullets]).join('\n'); const inWork = new Set(findSkills(worked));
    const skillRank = (s) => 10 * wanted.filter((w) => hasSkill(s, w)).length + (v.key !== 'lead' && SOFT.test(s) ? 0 : findSkills(s).some((x) => inWork.has(x)) ? 3 : findSkills(s).length ? 2 : 1);
    const skills = p.skills.map((s, i) => ({ s, i, r: skillRank(s) })).sort((a, b) => b.r - a.r || a.i - b.i).map((x) => x.s);
    const r = {
      ...v, headline: v.key === 'full' ? p.headline || p.jobs[0]?.title || '' : headlineFor(p, job), summary: summarize(p, score, rank, v.key, job),
      skills: skills.slice(0, v.key === 'full' ? 150 : 32), jobs, projects: v.key === 'full' ? p.projects : [...p.projects].sort((a, b) => rank(b) - rank(a)).slice(0, 6),
      awards: [...p.awards].sort((a, b) => rank(b) - rank(a)), awardsFirst: v.key === 'lead' && p.awards.length > 0,
      certifications: p.certifications, education: p.education, rejected: [],
    };
    return finish(r, p, score, job);
  });
}

function summarize(p, score, rank, key, job) {
  const lead = p.teamSize && !new RegExp(`team of ${p.teamSize}\\b`, 'i').test(p.summary) ? ` Leads a team of ${p.teamSize}.` : '';
  if (p.summary) {
    const all = sentences(p.summary); const fits = key === 'full' ? all : all.filter((s) => !clash(s, job)); const parts = fits.length ? fits : all;
    if (parts.length < all.length && parts.length < 3) return parts.join(' ') + lead;
    if (key === 'full' || parts.length < 3) return p.summary + (key === 'full' ? '' : lead);
    return [parts[0], ...parts.slice(1).sort((a, b) => rank(b) - rank(a)).slice(0, 3)].join(' ') + lead;
  }
  const years = totalYears(p); const top = score.skills.shown.slice(0, 5);
  if (!p.jobs[0]?.title) return '';
  return `${p.jobs[0].title}${years ? ` with ${years} years of experience` : ''}${top.length ? `, including ${top.length > 1 ? `${top.slice(0, -1).join(', ')} and ${top.at(-1)}` : top[0]}` : ''}.${lead}`;
}

export const resumeText = (r) => [r.headline, r.summary, r.skills.join(', '), ...r.jobs.flatMap((j) => [j.title, j.company, ...j.bullets.map((b) => b.text)]), ...(r.projects || []), ...r.awards, ...r.certifications, ...r.education].join('\n');

function finish(r, p, score, job) {
  const text = resumeText(r);
  r.coverage = { wanted: score.skills.wanted.length, shown: score.skills.wanted.filter((s) => hasSkill(text, s)), missing: score.skills.missing };
  r.warnings = sentences(r.summary).map((text) => ({ text, why: clash(text, job) })).filter((w) => w.why);
  r.changes = compare(p, r);
  return r;
}

// What differs from the person's own resume, in words they can check.
export function compare(p, r) {
  const out = [];
  if (r.headline !== p.headline) out.push({ part: 'Headline', kind: 'changed', before: p.headline, after: r.headline });
  if (r.summary !== p.summary) out.push({ part: 'Summary', kind: 'changed', before: p.summary, after: r.summary });
  const first = r.skills.slice(0, 8); const moved = first.filter((s) => p.skills.indexOf(s) > 7);
  if (moved.length) out.push({ part: 'Skills', kind: 'moved', after: moved.join(', '), note: 'Moved to the front' });
  const cut = p.skills.filter((s) => !r.skills.includes(s));
  if (cut.length) out.push({ part: 'Skills', kind: 'removed', before: cut.join(', ') });
  p.jobs.forEach((j, ji) => {
    const part = [j.title, j.company].filter(Boolean).join(', '); const now = r.jobs[ji].bullets; const used = new Set(now.flatMap((b) => b.src));
    now.forEach((b, n) => {
      const before = b.src.map((id) => p.jobs[ji].bullets[id.split('.')[1]]).join(' ');
      const old = Math.min(...b.src.map((id) => Number(id.split('.')[1])));
      if (before !== b.text) out.push({ part, kind: 'changed', before, after: b.text });
      else if (n === 0 && old > 0) out.push({ part, kind: 'moved', after: b.text, note: 'Moved to the top' });
    });
    j.bullets.forEach((b, i) => { if (!used.has(`${ji}.${i}`)) out.push({ part, kind: 'removed', before: b }); });
  });
  const gone = p.projects.filter((x) => !r.projects.includes(x)); if (gone.length) out.push({ part: 'Projects', kind: 'removed', before: gone.join('\n') });
  if (r.awardsFirst) out.push({ part: 'Awards', kind: 'moved', note: 'Moved above work history' });
  return out;
}

// ---------- Checking AI wording ----------
const numbers = (t) => (t.match(/\d[\d,.]*/g) || []).map((n) => n.replace(/[,.]+$/, '').replace(/,/g, ''));
const names = (t) => (t.match(/(?<![.!?:]\s|^|[•"(]\s*)\b[A-Z][A-Za-z0-9+#.]*[A-Za-z0-9+#]|\b[A-Z]{2,}\b/g) || []);

// Returns why a line can't be used, or '' when each number, skill and name in it is in the source.
export function unsupported(text, source, wholeProfile) {
  const have = new Set(numbers(source)); const extra = numbers(text).filter((n) => !have.has(n));
  if (extra.length) return `the number ${extra[0]} is not in your resume line`;
  const skill = findSkills(text).find((s) => !hasSkill(wholeProfile, s)); if (skill) return `${skill} is not in your resume`;
  const known = wholeProfile.toLowerCase(); const name = names(text).find((n) => !known.includes(n.toLowerCase()));
  if (name) return `"${name}" is not in your resume`;
  return '';
}

export function applyAiWording(p, job, base, ai) {
  const score = scoreJob(job, p); const whole = `${profileText(p)}\n${totalYears(p)} years${p.teamSize ? `\nLeads a team of ${p.teamSize}` : ''}\n${[...profileSkills(p)].join(', ')}`;
  return base.map((v) => {
    const w = ai.variants.find((x) => x.key === v.key); if (!w || v.key === 'full') return v;
    const r = structuredClone(v); r.rejected = [];
    const take = (text, source, where) => { const why = unsupported(text, source, whole); if (why) r.rejected.push({ where, text, why }); return !why && text.trim().length > 0; };
    if (take(w.summary, whole, 'Summary')) r.summary = w.summary.trim();
    r.jobs = r.jobs.map((j, ji) => {
      const lines = w.jobs.find((x) => x.job === ji)?.bullets || []; const used = new Set(); const bullets = [];
      for (const b of lines) {
        const src = [...new Set(b.from)].filter((i) => p.jobs[ji].bullets[i] !== undefined && !used.has(i)); if (!src.length) continue;
        const source = src.map((i) => p.jobs[ji].bullets[i]).join(' ');
        if (take(b.text, source, [j.title, j.company].join(', '))) { src.forEach((i) => used.add(i)); bullets.push({ text: b.text.trim(), src: src.map((i) => `${ji}.${i}`) }); }
      }
      for (const b of j.bullets) if (!b.src.some((id) => used.has(Number(id.split('.')[1])))) bullets.push(b); // whatever AI left out stays as written
      return { ...j, bullets };
    });
    r.ai = true;
    return finish(r, p, score, job);
  });
}

// Approval is tied to this exact text, contact line and posting.
export const fingerprint = (p, r, job) => createHash('sha256').update(JSON.stringify([p.name, p.email, p.phone, p.location, p.links, resumeText(r), r.jobs, job.id, job.applyUrl])).digest('hex');
