import { findSkills, hasSkill, shownSkills } from './skills.js';
import { words, escapeRe } from './text.js';

// ---------- Places ----------
const STATES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming', DC: 'District of Columbia' };
const ABROAD = /\b(india|canada|united kingdom|uk|england|ireland|germany|france|spain|poland|portugal|netherlands|israel|mexico|brazil|argentina|colombia|philippines|singapore|australia|japan|china|romania|ukraine|czech|hungary|italy|sweden|switzerland|emea|apac|latam|europe|costa rica|malaysia|vietnam|egypt|south africa|middle east|dubai|united arab emirates|saudi arabia|london|toronto|bangalore|bengaluru|hyderabad|pune|chennai|dublin|berlin|paris|krakow|warsaw|tel aviv|IND\d+)\b/i;
const US = /\b(united states|usa|u\.s\.a?|us)\b/i;

export function statesIn(text = '') {
  const out = new Set();
  for (const m of text.matchAll(/(?:^|[\s,(;/-])([A-Z]{2})(?=$|[\s,);/-])/g)) if (STATES[m[1]]) out.add(m[1]);
  for (const [k, v] of Object.entries(STATES)) if (k !== 'WA' && k !== 'VA' && new RegExp(`\\b${v}\\b`, 'i').test(text)) out.add(k);
  if (/\bvirginia\b/i.test(text.replace(/west virginia/gi, ''))) out.add('VA');
  if (/\bwashington\b/i.test(text) && !/washington,? *d\.?c/i.test(text)) out.add('WA');
  return [...out];
}
export const stateOf = (l) => statesIn(l.trim().length === 2 ? l.trim().toUpperCase() : l)[0] || '';

// yes: a chosen place, or remote when that is wanted. near: same state. maybe: the posting doesn't say.
export function locationFit(job, profile) {
  const loc = job.location || '';
  const remote = job.remote || /\bremote\b|work from home|anywhere/i.test(`${loc} ${job.title}`);
  const named = statesIn(loc);
  const states = named.length || !STATES[job.area] ? named : [job.area]; // a state's own site rarely repeats the state
  const abroad = ABROAD.test(loc) && !US.test(loc) && !states.length;
  if (abroad) return 'no';
  if (remote && profile.remote) return 'yes';
  for (const want of profile.locations) {
    const city = want.split(',')[0].trim();
    if (city.length > 2 && !Object.values(STATES).some((s) => s.toLowerCase() === city.toLowerCase())) {
      const st = stateOf(want);
      if (new RegExp(`\\b${escapeRe(city)}\\b`, 'i').test(loc) && (!st || !states.length || states.includes(st))) return 'yes';
    } else if (states.includes(stateOf(want))) return 'yes';
  }
  if (profile.locations.some((l) => states.includes(stateOf(l)))) return 'near';
  if (!loc || /^\d+ locations?$/i.test(loc) || /multiple|various|nationwide/i.test(loc) || (US.test(loc) && !states.length && !loc.includes(','))) return 'maybe';
  return !profile.locations.length && !profile.remote ? 'maybe' : 'no';
}

// ---------- Titles ----------
const LEVEL = new Set(['senior', 'sr', 'junior', 'jr', 'lead', 'staff', 'principal', 'i', 'ii', 'iii', 'iv', 'v', 'the', 'of', 'and', 'for', 'a', 'to', 'in', 'remote', 'associate', 'head', 'chief', 'hybrid', 'us', 'w2', 'level']);
const GENERIC = new Set(['engineer', 'engineering', 'manager', 'management', 'specialist', 'analyst', 'director', 'developer', 'consultant', 'coordinator', 'administrator', 'architect', 'technician', 'assistant', 'supervisor', 'officer', 'representative']);
const FAMILIES = [
  ['devops', 'sre', 'reliability', 'platform', 'cloud', 'infrastructure', 'devsecops', 'kubernetes', 'azure', 'aws', 'release'],
  ['delivery', 'program', 'project', 'scrum'], ['software', 'backend', 'fullstack', 'frontend', 'application', 'web'],
  ['data', 'analytics', 'etl', 'bi', 'warehouse'], ['ml', 'machine'], ['ai', 'mlops'], ['product'], ['hardware', 'mechanical', 'electrical', 'firmware', 'embedded'], ['design', 'designer', 'ux', 'ui'], ['ios', 'android', 'mobile'], ['scientist', 'science', 'research'], ['learning', 'training', 'education'],
  ['sales', 'account', 'partner', 'partners', 'partnership', 'partnerships', 'adoption', 'presales'], ['counsel', 'legal', 'attorney', 'paralegal', 'compliance'], ['nurse', 'rn', 'nursing', 'clinical', 'lpn'], ['accountant', 'accounting', 'bookkeeper', 'payable', 'receivable', 'finance', 'tax'],
  ['security', 'cybersecurity', 'infosec'], ['hr', 'recruiter', 'talent', 'people'], ['teacher', 'instructor', 'educator'], ['marketing', 'content', 'brand', 'martech', 'strategist'], ['qa', 'test', 'quality', 'sdet'],
];
const field = (w) => FAMILIES.findIndex((f) => f.includes(w));
const NEAR = new Set(['software', 'ai']); // fields that share a lot of work with most technical roles
const titleWords = (t) => [...new Set(words(t.replace(/full[ -]stack/gi, 'fullstack')
  .replace(/dev ops/gi, 'devops').replace(/information release|release of information/gi, 'records')))].filter((w) => !LEVEL.has(w));

// What to type into a job board: the subject of each role finds more than its full title.
export function searchTerms(roles) {
  const out = roles.map((r) => { const w = titleWords(r).filter((x) => !GENERIC.has(x)); return w.length ? w.slice(0, 2).join(' ') : r; });
  return [...new Set(out)].slice(0, 4);
}

export function titleRelevance(title, roles) {
  if (/\bintern(ship)?\b/i.test(title) && !roles.some((r) => /\bintern/i.test(r))) return 0;
  const have = titleWords(title); let best = 0;
  // The part before the first comma, dash or bracket says what the job is: "Android Engineer, Cloud" is Android work.
  const head = titleWords(title.split(/[,(|:]| [-–—] /)[0]); const says = (list) => list.filter((w) => field(w) >= 0); const main = says(head).length ? head : have;
  for (const role of roles) {
    const want = titleWords(role); if (!want.length) continue;
    const subject = want.filter((w) => !GENERIC.has(w)); const kind = want.filter((w) => GENERIC.has(w));
    const hit = (w) => (have.includes(w) ? 1 : FAMILIES.some((f) => f.includes(w) && f.some((x) => have.includes(x))) ? 0.7 : 0);
    const s = subject.length ? subject.reduce((n, w) => n + hit(w), 0) / subject.length : null;
    const k = kind.length ? kind.filter((w) => have.includes(w)).length / kind.length : 1;
    if (s === 0) continue; // sharing only "engineer" or "manager" is not a match
    const mine = want.map(field); const others = says(main).map(field).filter((f) => !mine.includes(f));
    const factor = !others.length ? 1 : others.every((f) => NEAR.has(FAMILIES[f][0])) ? 0.7 : 0.55;
    best = Math.max(best, (s === null ? k : 0.75 * s + 0.25 * k) * factor);
  }
  return best;
}

// ---------- The person ----------
const month = (s, end) => {
  if (!s) return null;
  if (/present|current|now/i.test(s)) return new Date();
  const y = s.match(/(19|20)\d\d/)?.[0]; if (!y) return null;
  const m = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].findIndex((x) => s.toLowerCase().includes(x));
  const n = s.match(/\b(0?[1-9]|1[0-2])\/(?:19|20)\d\d/)?.[1];
  return new Date(Number(y), m >= 0 ? m : n ? n - 1 : end ? 11 : 0, 1);
};
export const spanYears = (jobs) => {
  const months = new Set();
  for (const j of jobs) {
    const a = month(j.start), b = month(j.end || (j.start ? 'present' : ''), true); if (!a || !b) continue;
    for (let m = a.getFullYear() * 12 + a.getMonth(); m <= b.getFullYear() * 12 + b.getMonth(); m++) months.add(m);
  }
  return months.size / 12;
};
export const totalYears = (p) => Number(p.yearsExperience) || Math.floor(spanYears(p.jobs));

export function evidenceLines(p) {
  return [
    ...(p.skills.length ? [{ text: p.skills.join(', '), from: 'Skills list' }] : []),
    ...(p.summary ? [{ text: p.summary, from: 'Summary' }] : []),
    ...p.jobs.flatMap((j) => [{ text: j.title, from: j.company, job: j }, ...j.bullets.map((b) => ({ text: b, from: j.company, job: j }))]),
    ...(p.projects || []).map((t) => ({ text: t, from: 'Projects' })), ...p.awards.map((t) => ({ text: t, from: 'Awards' })), ...p.certifications.map((t) => ({ text: t, from: 'Certifications' })), ...p.education.map((t) => ({ text: t, from: 'Education' })),
    ...(p.teamSize ? [{ text: `Leads a team of ${p.teamSize}`, from: 'Profile', lead: true }] : []),
  ];
}
export const profileText = (p) => [p.headline, ...evidenceLines(p).map((e) => e.text)].join('\n');
export const profileSkills = (p) => { const s = shownSkills(profileText(p)); if (p.teamSize) s.add('team leadership'); return s; };

// ---------- The posting ----------
const HEAD = [
  ['pref', /prefer|nice to have|bonus|desired|plus(es)?$|ideal(ly)?\b|extra credit/i],
  ['skip', /^about (?!you\b|the (?:role|job|position|opportunity|team))|additional information|pay transparency|take care of|our people|life at|interview process|benefit|perks|we offer|what you.?ll get|about (us|the company|our)|equal (opportunity|employment)|compensation|salary|pay range|how to apply|our (values|culture|commitment)|why (join|work)|who we are|privacy|accommodation|disclaimer|diversity|eeo/i],
  ['req', /expect (?:from|of) you|we expect|we.?re looking for|about you$|your (?:background|profile|experience)|require|qualif|must have|you have|you.?ll (need|bring)|what you bring|who you are|skills|experience|education|knowledge|looking for|competenc|credential|minimum/i],
  ['duty', /responsib|duties|you.?ll (do|be doing)|what you will do|the role|role overview|day.to.day|job (summary|description)|overview|key (tasks|activities)|position (summary|purpose)|essential functions|your impact/i],
];
const isHeading = (l) => l.length < 75 && !/^•/.test(l) && !/[.;,]$/.test(l) && (l.endsWith(':') || l.split(' ').length <= 9);
const BOILER = /\b(salary|base pay|pay range|compensation|equal opportunity|geographic locations?|accommodations?|e-verify|background check|401\(?k|without regard to|benefits|rsus?|equity grant)\b/i;
export const YEARS = /(\d{1,2})\s*(?:\+|plus)?\s*(?:(?:-|–|to)\s*\d{1,2}\s*\+?\s*)?(?:years?|yrs?)\b/i;
const LEAD = /\b(direct reports|people manage|supervis\w+|(?:manag|lead|led|build|mentor|coach)\w*\s+(?:\w+[\s,]+){0,5}(?:teams?|engineers|staff|people|employees|managers))\b/i;
const DEGREE = /\b(bachelor|master|associate.?s? degree|b\.?s\.?c?\b|m\.?s\.?\b(?= in| degree)|college degree|degree in|ph\.?d|high school|ged)\b/i;

export function readRequirements(description) {
  let section = null, sawReq = false, listed = false; const out = []; const lines = description.split('\n').map((l) => l.trim()).filter(Boolean);
  const headingOf = (l) => (isHeading(l) ? HEAD.find(([, re]) => re.test(l))?.[0] : undefined);
  if (lines.some((l) => ['req', 'duty'].includes(headingOf(l)))) section = 'skip'; // with headings, whatever comes before the first one is about the employer
  for (const line of lines) {
    const found = headingOf(line); if (found) { section = found; listed = false; sawReq ||= section === 'req'; continue; }
    if (line.startsWith('•')) listed = true;
    else if (listed && line.length > 120 && section !== 'skip') section = 'skip'; // a long paragraph after a list is the company text at the end
    if (section === 'skip') continue;
    const pieces = line.startsWith('•') || line.length < 220 ? [line.replace(/^[•*-]\s*/, '')] : line.split(/(?<=[.;])\s+(?=[A-Z])/);
    for (const text of pieces) {
      if (text.length < 4 || text.length > 600 || BOILER.test(text)) continue;
      const kind = section || (YEARS.test(text) || /must|require/i.test(text) ? 'req' : 'duty');
      out.push({ text, kind: kind === 'req' && /\b(preferred|a plus|nice to have|desirable)\b/i.test(text) ? 'pref' : kind });
    }
  }
  const seen = new Set();
  return out.filter((r) => !seen.has(r.text) && seen.add(r.text)).map((r) => ({ ...r, skills: findSkills(r.text.replace(/\b(?:is|are|we.re|now|currently) hiring\b|hiring (?:range|manager|process)/gi, '')) }))
    .filter((r) => r.kind !== 'duty' || r.skills.length || LEAD.test(r.text)).slice(0, 45)
    .map((r) => (!sawReq && r.kind === 'duty' ? { ...r, kind: 'req' } : r));
}

function rate(req, p, have, lines) {
  const parts = []; const notes = []; let evidence = null;
  const { text } = req;
  if (req.skills.length) {
    const hit = req.skills.filter((s) => have.has(s)); const missing = req.skills.filter((s) => !have.has(s));
    const either = /\bor\b|such as|e\.g\.|including|like\b|similar|\betc\b/i.test(text);
    parts.push(!missing.length ? 1 : !hit.length ? 0 : either ? (hit.length >= missing.length ? 1 : 0.5) : 0.5);
    if (missing.length) notes.push(`Not in the resume: ${missing.join(', ')}`);
    const best = lines.map((l) => ({ l, n: hit.filter((s) => (l.has ||= shownSkills(l.text)).has(s)).length + (l.job ? 1.5 : 0) })).sort((a, b) => b.n - a.n)[0];
    if (hit.some((s) => best.l.has.has(s))) evidence = best.l;
  }
  const y = text.match(YEARS);
  if (y && !/years? (of age|old)/i.test(text)) {
    const need = Number(y[1]); const total = totalYears(p);
    if (!total) notes.push('Add job dates so years can be compared');
    else {
      const general = req.skills.length || /(?:years?|yrs?)\W+(?:of )?(?:(?:professional|work|relevant|related|total|overall|industry|progressive) )*experience\s*(?:[.,;]|$|required|preferred)/i.test(text);
      parts.push(total >= need ? (general ? 1 : 0.5) : total >= need - 1 ? 0.5 : 0);
      if (total >= need && !general) notes.push('Check that it is the same kind of work');
      notes.push(`${total} years in total, ${need} asked`);
      const main = req.skills.find((s) => have.has(s));
      if (main && total >= need) {
        const n = Math.floor(spanYears(p.jobs.filter((j) => shownSkills([j.title, ...j.bullets].join('\n')).has(main))));
        if (n < need) { parts.push(0.5); notes.push(n ? `about ${n} of them show ${main}` : `no dated job shows ${main}`); }
      }
    }
  }
  if (LEAD.test(text) && !req.skills.some((s) => /people management|team leadership|mentoring/.test(s))) {
    const l = lines.find((x) => x.lead) || lines.find((x) => LEAD.test(x.text)) || lines.find((x) => /\b(lead|manager|supervisor|director)\b/i.test(x.job?.title || ''));
    parts.push(l ? 1 : 0); if (l) evidence ||= l; else notes.push('No team leadership shown');
  }
  if (DEGREE.test(text)) {
    const rank = (t) => (/ph\.?d|doctor/i.test(t) ? 4 : /master|\bm\.?s\.?\b|\bm\.?tech|mba|\bmca\b/i.test(t) ? 3 : /bachelor|\bb\.?s\.?c?\b|\bb\.?a\.?\b|b\.?tech|\bb\.?e\.?\b/i.test(t) ? 2 : /associate/i.test(t) ? 1.5 : /high school|ged/i.test(t) ? 1 : 0);
    const mine = Math.max(0, ...p.education.map(rank));
    const need = /bachelor|\bb\.?s\.?c?\b/i.test(text) ? 2 : /associate/i.test(text) ? 1.5 : rank(text) || 2;
    if (mine >= need) { parts.push(1); evidence ||= { text: p.education.find((e) => rank(e) === mine), from: 'Education' }; }
    else if (/equivalent|in lieu|or .{0,40}experience/i.test(text) && totalYears(p) >= 4) { parts.push(1); notes.push('Experience accepted instead of a degree'); }
    else { parts.push(0); notes.push(p.education.length ? 'Degree level not shown' : 'No education in the profile'); }
  }
  if (!parts.length) return { ...req, match: 'check', note: 'Read this one yourself' };
  const avg = parts.reduce((a, b) => a + b, 0) / parts.length;
  return { ...req, score: avg >= 0.95 ? 1 : avg <= 0.2 ? 0 : 0.5, match: avg >= 0.95 ? 'yes' : avg <= 0.2 ? 'no' : 'partly', note: notes.join('. '), evidence: evidence ? [{ text: evidence.text.slice(0, 260), from: evidence.from }] : [] };
}

// Eligibility terms, quoted from the posting so the person can judge them.
const TERMS = [
  ['sponsor-no', /(?:not|unable to|cannot|can.?t|won.?t|no)\b[^.\n]{0,60}\bsponsor|sponsorship[^.\n]{0,40}\b(?:not (?:available|provided|offered)|unavailable)|without[^.\n]{0,40}sponsorship/i, 'Will not sponsor a visa'],
  ['sponsor-yes', /(?:will|can|able to|offer|provide|support)\b[^.\n]{0,40}\b(?:visa|immigration|h-?1b)\b[^.\n]{0,30}(?:sponsor|support|assist)|immigration (?:support|assistance)/i, 'Mentions visa support'],
  ['citizen', /(?:must be|only|require[sd]?)[^.\n]{0,30}\b(?:u\.?s\.?|united states) citizen|(?:u\.?s\.?|united states) citizen(?:ship)?[^.\n]{0,30}(?:required|only|is a must)/i, 'US citizens only'],
  ['clearance', /(?:active|current|obtain|require[sd]?|hold|possess)[^.\n]{0,40}\b(?:security clearance|secret clearance|ts\/sci|top secret)|\bpublic trust\b/i, 'Needs a security clearance'],
  ['internal', /\b(?:internal (?:candidates|applicants) only|current (?:state )?employees only)\b/i, 'Open only to current employees'],
];
export function eligibility(job, p) {
  const text = job.description || ''; const out = [];
  for (const [code, re, label] of TERMS) {
    if (code === 'sponsor-yes' && out.some((t) => t.code === 'sponsor-no')) continue;
    const m = text.match(re); if (!m) continue;
    const from = Math.max(text.lastIndexOf('\n', m.index), text.lastIndexOf('. ', m.index) + 1, 0);
    const ends = [text.indexOf('\n', m.index + m[0].length), text.indexOf('. ', m.index + m[0].length)].filter((x) => x > 0);
    const blocks = (code === 'sponsor-no' && p.sponsorship === 'yes') || (code === 'citizen' && p.citizen === 'no') || code === 'internal' || (code === 'clearance' && p.citizen === 'no' && !/public trust/i.test(m[0]));
    out.push({ code, label, quote: text.slice(from, ends.length ? Math.min(...ends) : undefined).trim().slice(0, 300), blocks });
  }
  return out;
}

// The person's side is the same for every job, so it is worked out once.
const ready = new WeakMap();
const prepared = (p) => { if (!ready.has(p)) ready.set(p, { have: profileSkills(p), lines: evidenceLines(p) }); return ready.get(p); };

// judged: requirements the AI compared by meaning (see judge.js). Without it, the built-in rules compare them.
export function scoreJob(job, p, judged = null) {
  const { have, lines } = prepared(p);
  const reqs = judged ? judged.requirements : readRequirements(job.description || '').map((r) => rate(r, p, have, lines));
  const weight = { req: 2, pref: 1, duty: 0.75 }; let got = 0, all = 0;
  for (const r of reqs) if (r.match !== 'check') { got += weight[r.kind] * r.score; all += weight[r.kind]; }
  const scored = reqs.filter((r) => r.match !== 'check');
  const fit = scored.length >= 3 ? Math.round((100 * got) / all) : null;
  const terms = eligibility(job, p); const wanted = [...new Set(findSkills(`${job.title}\n${reqs.map((r) => r.text).join('\n')}`))];
  const gaps = reqs.filter((r) => r.kind === 'req' && r.match === 'no');
  const compared = scored.filter((r) => r.kind !== 'duty').length, unclear = reqs.filter((r) => r.match === 'check' && r.kind === 'req').length;
  const reasons = []; let level = fit === null ? null : fit >= 78 ? 3 : fit >= 58 ? 2 : 1;
  const blocker = terms.find((t) => t.blocks); const where = locationFit(job, p);
  if (level !== null) {
    const strong = scored.filter((r) => r.kind !== 'duty' && r.match === 'yes').length, asked = scored.filter((r) => r.kind !== 'duty').length;
    if (asked) reasons.push(`The resume shows ${strong} of the ${asked} listed requirements that can be compared.`);
    if (gaps.length) reasons.push(`${gaps.length} required ${gaps.length === 1 ? 'item is' : 'items are'} not shown.`);
    if (gaps.length >= 3 && level === 3) level = 2;
    if (judged?.role === 'different') { level = 1; reasons.push('The work is a different kind of role than the ones chosen.'); }
    else if (!judged && p.targetRoles.length && titleRelevance(job.title, p.targetRoles) < 0.6) { level = Math.min(level, 2); reasons.push('The title points to a different kind of role than the ones chosen.'); }
    if (!judged && level === 3 && (compared < 4 || unclear > compared)) { level = 2; reasons.push('Only part of the requirements could be compared by keywords, so read the posting before you trust the score.'); }
    const age = job.posted ? (Date.now() - new Date(job.posted)) / 86400000 : 0;
    if (age > 180) { level = 1; reasons.push(`Posted about ${Math.round(age / 30)} months ago. It may be a standing advert, so ask if it is still open.`); }
    else if (age > 45) { level = Math.max(1, level - 1); reasons.push(`Posted about ${Math.round(age)} days ago, so it may be well along or closed.`); }
    if (p.sponsorship === 'yes' && !terms.some((t) => t.code.startsWith('sponsor'))) reasons.push('Visa sponsorship is not mentioned. Ask before you apply.');
    if (where === 'near') reasons.push('Same state as you want, but another city. Check the distance.');
    if (where === 'yes' && job.remote && statesIn(job.location || '').length && !p.locations.some((l) => statesIn(job.location).includes(stateOf(l))) && !/\bremote|work from home|telework|telecommut|virtual/i.test(`${job.title} ${job.location} ${job.description}`)) { if (level === 3) level = 2; reasons.push(`The employer's listing is marked remote, but it names ${job.location} and the text never mentions remote work. Ask before you apply.`); }
    if (where === 'maybe') reasons.push('The exact location is not clear from the posting.');
  } else reasons.push('The posting lists too few specific requirements to score.');
  if (job.closes && job.closes < new Date().toISOString().slice(0, 10)) reasons.unshift(`The closing date was ${job.closes}.`);
  if (blocker) reasons.unshift(`${blocker.label}, which conflicts with your profile.`);
  // A skill the AI found under another name isn't missing.
  const met = judged ? new Set(reqs.filter((r) => r.match === 'yes').flatMap((r) => findSkills(r.text))) : new Set();
  return {
    ai: Boolean(judged), fit, outlook: blocker ? 'Ruled out' : level === null ? 'Unknown' : ['', 'Low', 'Fair', 'Good'][level], reasons, requirements: reqs, terms, where,
    skills: { wanted, shown: wanted.filter((s) => have.has(s) || met.has(s)), missing: wanted.filter((s) => !have.has(s) && !met.has(s)) },
  };
}
