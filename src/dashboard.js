// Everything the home page shows for one person, from their scored jobs and applications.
const DAY = 86400000;
const daysSince = (t) => Math.floor((Date.now() - new Date(t)) / DAY);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function buildDashboard(p, jobs, apps, lastSearch) {
  const open = jobs.filter((j) => !j.status && !j.closed); const good = open.filter((j) => j.outlook === 'Good'), fair = open.filter((j) => j.outlook === 'Fair');
  const count = (...s) => apps.filter((a) => s.includes(a.status)).length;
  const stages = [['Resume ready', count('draft')], ['Approved, not sent', count('approved')], ['Applied', count('applied')], ['Interview', count('interview')], ['Offer', count('offer')], ['Closed', count('rejected', 'withdrawn')]].map(([name, n]) => ({ name, n }));

  // Skills that keep coming up in jobs of the right kind and are not in the profile.
  const near = jobs.filter((j) => j.rel >= 0.6 && j.outlook !== 'Ruled out'); const gaps = new Map();
  for (const j of near) for (const s of j.missing) gaps.set(s, (gaps.get(s) || 0) + 1);
  const sectors = new Map(); for (const j of [...good, ...fair]) sectors.set(j.sector, (sectors.get(j.sector) || 0) + 1);
  const top = (m, n) => [...m].map(([name, c]) => ({ name, n: c })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).slice(0, n);

  const todo = []; const add = (text, why, to) => todo.push({ text, why, to });
  if (!p.jobs.length) add('Add a resume', 'Everything else is built from it.', 'profile');
  if (!p.targetRoles.length || !(p.locations.length || p.remote)) add('Choose job titles and locations', 'The search needs both.', 'profile');
  const ready = !todo.length;
  for (const a of apps.filter((x) => x.status === 'approved' && !x.closed).slice(0, 3)) add(`Send your application to ${a.employer}`, `You approved ${a.title}, but it is not marked as sent.`, `applications/${a.id}`);
  for (const a of apps.filter((x) => x.status === 'interview').slice(0, 2)) add(`Prepare for ${a.employer}`, `Reread the resume you sent for ${a.title}.`, `applications/${a.id}`);
  for (const a of apps.filter((x) => x.status === 'applied' && daysSince(x.updated) >= 10).slice(0, 2)) add(`Follow up with ${a.employer}`, `No change for ${daysSince(a.updated)} days on ${a.title}.`, `applications/${a.id}`);
  if (ready && !lastSearch) add('Run the first search', 'It takes about a minute or two.', 'jobs');
  else if (ready && daysSince(lastSearch) >= 3) add('Search again', `The last search was ${daysSince(lastSearch)} days ago.`, 'jobs');
  if (good.length) add(`Make a resume for ${good[0].title}`, `${good[0].employer}: ${good[0].fit}% fit, the strongest match so far.`, `jobs/${good[0].id}`);
  if (count('draft')) add(`Review ${plural(count('draft'), 'resume')} waiting for your approval`, 'Nothing can be sent until you approve it.', 'applications');
  if (p.jobs.length && !p.sponsorship) add('Say if a visa sponsor is needed', 'Jobs that rule it out can then be flagged.', 'profile');
  if (p.jobs.length && !p.education.length) add('Add education', 'Most postings ask for it, so it lowers the scores.', 'profile');
  if (p.jobs.some((j) => !j.start)) add('Add dates to every job', 'Years of experience are counted from them.', 'profile');

  return {
    name: p.name, ready, lastSearch, todo: todo.slice(0, 5), totals: { jobs: open.length, good: good.length, fair: fair.length, sent: count('applied', 'interview', 'offer', 'rejected', 'withdrawn'), interviews: count('interview', 'offer'), offers: count('offer') },
    best: [...good, ...fair].slice(0, 5).map(({ id, title, employer, location, fit, outlook }) => ({ id, title, employer, location, fit, outlook })), stages, gaps: top(gaps, 6), compared: near.length, sectors: top(sectors, 6),
  };
}
