// AI matching: checks what the AI said, keeps it, and says when it is out of date.
import { createHash } from 'node:crypto';
import { evidenceLines, totalYears, YEARS } from './match.js';
import { judgeJob, AiError } from './ai.js';

const plain = (t) => ` ${t.toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu, ' ').trim()} `;

// Anything the judgement depends on. A new phone number keeps it; a new skill or a changed posting doesn't.
export const judgeHash = (p, job) => createHash('sha256').update(JSON.stringify([1, p.targetRoles, p.yearsExperience, evidenceLines(p).map((l) => [l.from, l.text, l.job?.start, l.job?.end]), job.title, job.description])).digest('hex');

// The AI only points at lines: the wording shown always comes from the posting and the profile.
export function verify(p, job, answer) {
  const posting = plain(job.description || ''); const lines = evidenceLines(p); const seen = new Set(); const requirements = []; const years = totalYears(p);
  for (const r of answer.requirements.slice(0, 60)) {
    const key = plain(r.quote); if (key.trim().length < 2 || !posting.includes(key) || seen.has(key)) continue; seen.add(key);
    const proof = [...new Set(r.proof)].map((n) => lines[n]).filter(Boolean).slice(0, 2); let { match } = r; let note = r.note.trim().slice(0, 300);
    if ((match === 'yes' || match === 'partly') && !proof.length) { match = 'no'; note = 'No line in the profile proves it.'; }
    const asked = Number(r.quote.match(YEARS)?.[1]);
    if (match === 'yes' && asked && years && years < asked && !/years? (of age|old)/i.test(r.quote)) { match = 'partly'; note = `${years} years in total, ${asked} asked.`; }
    const shown = match === 'yes' || match === 'partly';
    requirements.push({ text: r.quote.trim(), kind: r.kind, match, score: { yes: 1, partly: 0.5, no: 0 }[match], note, evidence: shown ? proof.map((l) => ({ text: l.text.slice(0, 260), from: l.from })) : [] });
  }
  if (requirements.length < answer.requirements.length / 2) throw new AiError('The AI answer did not match the posting, so it was not used.');
  return { role: answer.role, requirements };
}

export async function judge(db, ai, p, job) {
  const result = verify(p, job, await judgeJob(ai, p, job));
  db.prepare('INSERT INTO judgements SELECT id, ?, ?, ?, ? FROM profiles WHERE id = ? ON CONFLICT DO UPDATE SET hash = excluded.hash, data = excluded.data, at = excluded.at').run(job.id, judgeHash(p, job), JSON.stringify(result), new Date().toISOString(), p.id);
}

// The saved answer, or null when there is none or the profile or posting changed since.
export function current(row, p, job) {
  return row?.hash && row.hash === judgeHash(p, job) ? JSON.parse(row.judged) : null;
}
