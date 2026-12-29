import { h, api, toast, act, link, field, dialog } from './ui.js';

const S = { me: null, people: [], pid: Number(localStorage.getItem('pid')) || 0, filter: { q: '', sector: '', outlook: '', stage: '' } };
const main = document.getElementById('main'), bar = document.getElementById('bar');
const show = (...x) => main.replaceChildren(...x.flat().filter(Boolean));
const go = (x) => { if (location.hash === `#/${x}`) route(); else location.hash = `#/${x}`; };
const STATUS = { draft: 'Resume ready', approved: 'Approved, not sent', applied: 'Applied', interview: 'Interview', offer: 'Offer', rejected: 'Not selected', withdrawn: 'Withdrawn' };
const day = (d) => (d ? new Date(d.length === 10 ? `${d}T12:00` : d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const tag = (t) => h(`span.tag.${t.split(' ')[0]}`, t === 'Unknown' ? 'Not scored' : t);
const lines = (t) => t.split('\n').map((x) => x.trim()).filter(Boolean), commas = (t) => t.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);

function drawBar(at) {
  const pick = h('select', { 'aria-label': 'Person', onchange: (e) => { if (e.target.value === 'new') return addPerson(); setPerson(Number(e.target.value)); go('home'); } },
    S.people.map((p) => h('option', { value: p.id, selected: p.id === S.pid }, p.name)), h('option', { value: 'new' }, 'Add a person'));
  bar.replaceChildren(h('span.brand', 'Job Finder'), h('nav', { 'aria-label': 'Main' }, [['home', 'Dashboard'], ['jobs', 'Jobs'], ['applications', 'Applications'], ['profile', 'Profile'], ['places', 'Where to search'], ['ai', 'AI']].map(([k, t]) => h('a', { href: `#/${k}`, 'aria-current': at === k && 'page' }, t))),
    h('div.row.right', pick, h('a', { href: '#/account' }, 'Account'), h('button.link', { onclick: act(async () => { await api('/logout', { method: 'POST' }); location.hash = ''; boot(); }) }, 'Sign out')));
}
const setPerson = (id) => { S.pid = id; localStorage.setItem('pid', id); };
async function addPerson() { const { id } = await api('/profiles', { method: 'POST', body: {} }); S.people = await api('/profiles'); setPerson(id); go('profile'); }
const P = (x = '') => `/profiles/${S.pid}${x}`;

// ---------- Sign in ----------
function auth(isNew = true) {
  bar.replaceChildren();
  const email = h('input', { type: 'email', autocomplete: 'email', required: true }), pass = h('input', { type: 'password', autocomplete: isNew ? 'new-password' : 'current-password', required: true, minlength: isNew ? 10 : 1 }), code = h('input', { autocomplete: 'off' });
  show(h('div.auth', h('div.stack', h('h1', 'Find jobs you can get, and show employers why'), h('ul', h('li', 'Searches the careers sites of state government, hospitals, product companies and any employer you add'), h('li', 'Compares every listed requirement with the resume and shows the gaps'), h('li', 'Makes three versions of the resume for each job, using only true facts'), h('li', 'Never applies for you: you approve each application and send it yourself'))),
    h('form.panel.stack', { onsubmit: act(async () => { await api(isNew ? '/signup' : '/login', { method: 'POST', body: { email: email.value, password: pass.value, code: code.value } }); await boot(); }) },
      h('h2', isNew ? 'Create an account' : 'Sign in'), field('Email', email), field('Password', pass, isNew && 'At least 10 characters'), isNew && S.me?.needsCode && field('Invite code', code), h('button.main', isNew ? 'Create account' : 'Sign in'), isNew && h('p.soft.small', 'By creating an account you agree to the ', h('a', { href: '#/terms' }, 'terms'), ' and the ', h('a', { href: '#/privacy' }, 'privacy notice'), '.'), h('div.row', h('button.link', { type: 'button', onclick: () => auth(!isNew) }, isNew ? 'I already have an account' : 'Create a new account'), !isNew && h('button.link', { type: 'button', onclick: forgot }, 'Forgot password?')))));
}
const single = (title, ...x) => { bar.replaceChildren(); show(h('div.single.stack', h('h1', title), ...x)); };
function forgot() {
  const email = h('input', { type: 'email', autocomplete: 'email', required: true }); const back = h('button.link', { type: 'button', onclick: () => auth(false) }, 'Back to sign in');
  if (!S.me?.mail) return single('Reset your password', h('p', 'This copy of the app does not send email. On the computer that runs it, open a terminal in the app folder and run:'), h('p', h('code', 'npm run reset-password -- you@example.com')), h('div', back));
  single('Reset your password', h('form.panel.stack', { onsubmit: act(async () => { await api('/forgot', { method: 'POST', body: { email: email.value } }); single('Check your email', h('p', `If ${email.value} has an account, a link to choose a new password is on its way. It works for 1 hour.`), h('div', back)); }) }, field('Email', email), h('div.row', h('button.main', 'Send the link'), back)));
}
function resetView(token) {
  const next = h('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: 10 });
  single('Choose a new password', h('form.panel.stack', { onsubmit: act(async () => { await api('/reset', { method: 'POST', body: { token, next: next.value } }); toast('Password changed. Other devices were signed out.'); history.replaceState(null, '', '#/home'); await boot(); }) }, field('New password', next, 'At least 10 characters'), h('div', h('button.main', 'Save password'))));
}
const confirmView = (token) => single('Confirm your email', h('div', h('button.main', { onclick: act(async () => { await api('/confirm', { method: 'POST', body: { token } }); toast('Email confirmed.'); history.replaceState(null, '', '#/home'); await boot(); }) }, 'Confirm my email')));
const waitingView = () => single('Check your email', h('p', `Open the link we sent to ${S.me.user.email} to confirm it is yours. Then come back here.`), h('div.row', h('button.main', { onclick: boot }, 'I confirmed it'), h('button', { onclick: act(async () => { await api('/confirm-again', { method: 'POST' }); toast('Sent again. Look in the spam folder too.'); }) }, 'Send it again'), h('button.link', { onclick: act(async () => { await api('/logout', { method: 'POST' }); boot(); }) }, 'Sign out')));

// ---------- Privacy and terms ----------
const legal = (title, parts) => { single(title, ...parts.flatMap(([t, ...ps]) => [h('h2', t), ...ps.map((p) => h('p', p))]), h('div', h('a.btn', { href: '#/home' }, 'Back to Job Finder'))); scrollTo(0, 0); };
const contact = () => (S.me?.contact ? `Write to ${S.me.contact}.` : 'Ask the person who runs this copy of the app.');
const privacyView = () => legal('Privacy notice', [
  ['What is stored', 'Your email, a scrambled form of your password, the profiles and resumes you add, the jobs found for you, your applications and their history, and a Claude API key if you add one. The key is encrypted. A cookie keeps you signed in for 30 days. There are no ads and no tracking.', 'Files you upload are read and then dropped. Only the text that goes into the profile is kept.'],
  ['Who else receives it', 'Employers: searches send job titles, places and the app\'s own address to their job boards. Your name and resume are never sent to them by the app. You send applications yourself.', 'Anthropic: only when AI is on, the text of your resume and of job postings is sent to its Claude service, which keeps it under Anthropic\'s own terms, for the current model up to 30 days.', S.me?.mail ? 'Resend: delivers account emails, so it receives your email address and the message.' : 'Email: this copy sends no email.', 'The company that hosts the app stores its data. Nothing is sold.'],
  ['How long it is kept', 'Until you delete it. Deleting your account removes your data from the app at once. Daily backups of the database are replaced after seven backup days, and the host may keep its own copies a little longer.'],
  ['Your choices', 'On the Account page you can download everything or delete the account. You can remove a person or an API key at any time. Add someone else\'s resume only if they agreed to it.'],
  ['Questions', contact()]]);
const termsView = () => legal('Terms of use', [
  ['What the app does', 'It finds job postings, compares them with a resume and helps word that resume. It never applies for you. Fit and outlook are estimates, not a promise of an interview or a job.'],
  ['Your part', 'Be at least 18. Use true information, and check every resume before you send it. Add other people only with their agreement. Do not try to break the app, reach other people\'s data, or use it to collect postings in bulk.'],
  ['Postings', 'They come from employers\' own sites and can be out of date or wrong. The employer\'s page is what counts.'],
  ['Cost', 'If you add your own Claude API key, Anthropic bills you. The monthly limit in the app is based on estimates, so set one in the Claude Console too.'],
  ['No warranty', 'The app is provided as it is and can stop or change. As far as the law allows, the person who runs it is not liable for losses from using it.'],
  ['Questions', contact()]]);

// ---------- Profile ----------
async function profileView() {
  const p = await api(P()); let jobs = structuredClone(p.jobs); let dirty = false, touched = false; const F = {};
  const inp = (k, v, o = {}) => (F[k] = h(o.area ? 'textarea' : 'input', { value: v ?? '', oninput: () => { dirty = true; }, ...o, area: undefined }));
  const sel = (k, v, opts) => (F[k] = h('select', { onchange: () => { dirty = true; } }, opts.map(([a, b]) => h('option', { value: a, selected: a === v }, b))));
  const jobBox = h('div.stack');
  const drawJobs = () => jobBox.replaceChildren(...jobs.map((j, i) => {
    const e = (k, l, hint) => field(l, h('input', { value: j[k], oninput: (ev) => { j[k] = ev.target.value; dirty = true; } }), hint);
    return h('div.jobedit.stack', h('div.grid2', e('title', 'Job title'), e('company', 'Employer'), e('start', 'Start', 'For example Apr 2018'), e('end', 'End', 'Or Present'), e('location', 'Location')),
      field('What you did', h('textarea', { rows: Math.min(14, 3 + j.bullets.length * 2), value: j.bullets.join('\n'), oninput: (ev) => { j.bullets = lines(ev.target.value); dirty = true; } }), 'One point on each line. Include numbers where you can.'),
      h('div', h('button.link', { type: 'button', onclick: () => { jobs.splice(i, 1); dirty = touched = true; drawJobs(); } }, 'Remove this job')));
  }), h('div', h('button', { type: 'button', onclick: () => { jobs.push({ title: '', company: '', location: '', start: '', end: '', bullets: [] }); touched = true; drawJobs(); } }, 'Add a job')));
  const fill = (d) => { // a read resume replaces resume facts and keeps search choices that are already set
    if (d.jobs.length) jobs = d.jobs;
    for (const k of ['name', 'headline', 'email', 'phone', 'location', 'summary']) F[k].value = d[k] || F[k].value;
    for (const k of ['links', 'projects', 'awards', 'certifications', 'education']) F[k].value = d[k].length ? d[k].join('\n') : F[k].value;
    F.skills.value = d.skills.join(', '); if (d.teamSize) F.teamSize.value = d.teamSize; 
    F.targetRoles.value ||= d.targetRoles.join('\n'); F.locations.value ||= d.locations.join('\n'); dirty = true; touched = false; drawJobs();
  };
  const state = h('div.stack', { role: 'status' }); let turn = 0;
  const tell = (kind, ...x) => state.replaceChildren(h(`div.note${kind}.stack`, ...x));
  const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
  const found = (d) => `found ${count(d.jobs.length, 'job')}, ${count(d.skills.length, 'skill')}, ${count(d.education.length, 'education line')}, ${count(d.awards.length, 'award')} and ${count(d.certifications.length, 'certification')}`;
  // A new profile is saved at once. One that already has a work history waits for the person to save.
  const fresh = !p.jobs.length;
  const put = async (d) => { fill(d); if (fresh) await store(); };
  const next = () => (fresh ? h('div.row', h('b', 'The profile is filled in and saved.'), h('span', 'Check each part below.'), h('a', { href: '#/jobs' }, 'Go to jobs')) : h('b', 'The profile is filled in. Check each part below, then choose Save profile.'));
  const read = async (opts, name = 'the text') => {
    const mine = ++turn; const here = () => mine === turn && state.isConnected;
    tell('', h('b', `Reading ${name}`), h('progress', { 'aria-label': 'Reading the resume' }));
    try {
      const { profile } = await api('/read-resume', { method: 'POST', ...opts }); if (!here()) return;
      await put(profile); const first = `${name}: ${found(profile)}`; if (!S.me.ai) return tell('', next(), h('span', `${first}.`));
      tell('', next(), h('span', `${first}. AI is now reading it more closely, which can take a minute or two. Stay on this page to get the result.`), h('progress', { 'aria-label': 'AI is reading the resume' }));
      let r; try { r = await api('/read-resume?ai=1', { method: 'POST', ...opts }); } catch (e) { r = { note: e.message }; }
      if (!here()) return;
      if (!r.ai) return tell('', next(), h('span', `${first}. ${r.note || 'AI did not read it.'} The built-in reader was used instead.`));
      const use = async () => { await put(r.profile); tell('', next(), h('span', `${name}: ${found(r.profile)}, read by AI.`)); };
      if (!touched) return await use();
      tell('', h('b', 'AI finished reading the resume.'), h('span', `It ${found(r.profile)}. You changed the profile in the meantime, so nothing was replaced.`), h('div', h('button', { type: 'button', onclick: act(use) }, 'Replace with the AI reading')));
    } catch (e) { if (here()) tell('.bad', h('b', `Could not read ${name}`), h('span', e.message)); }
  };
  const file = h('input', { type: 'file', accept: '.pdf,.docx,.txt', 'aria-label': 'Resume file', onchange: act(async (e) => { const f = e.target.files[0]; if (!f) return; await read({ raw: f }, f.name); }), onclick: (e) => { e.target.value = ''; } }); // emptied on click, so the same file can be chosen again
  const paste = h('textarea', { 'aria-label': 'Resume text' });
  const store = async () => {
    const body = { ...p, name: F.name.value, headline: F.headline.value, email: F.email.value, phone: F.phone.value, location: F.location.value, summary: F.summary.value, links: lines(F.links.value), skills: commas(F.skills.value), projects: lines(F.projects.value), awards: lines(F.awards.value), certifications: lines(F.certifications.value), education: lines(F.education.value), yearsExperience: F.yearsExperience.value === '' ? '' : Number(F.yearsExperience.value), teamSize: F.teamSize.value === '' ? '' : Number(F.teamSize.value), targetRoles: lines(F.targetRoles.value), locations: lines(F.locations.value), remote: F.remote.checked, sponsorship: F.sponsorship.value, citizen: F.citizen.value, jobs: jobs.filter((j) => j.title || j.company || j.bullets.length) };
    delete body.id; await api(P(), { method: 'PUT', body }); dirty = false; S.people = await api('/profiles'); drawBar('profile');
  };
  const save = act(async () => { await store(); toast('Profile saved'); }, 'Saving');
  const yn = [['', 'Not answered'], ['yes', 'Yes'], ['no', 'No']];
  show(h('form.stack', { onsubmit: save, oninput: (e) => { if (e.target !== file && e.target !== paste) touched = true; } }, h('div.row.between', h('h1', p.name ? `Profile: ${p.name}` : 'New profile'), h('button.link', { type: 'button', onclick: () => { const d = dialog(h('div.stack', h('h2', `Delete ${p.name || 'this person'}?`), h('p', 'This removes the profile, its jobs and its applications. It cannot be undone.'), h('div.row', h('button', { onclick: () => d.close() }, 'Keep'), h('button.main', { onclick: act(async () => { await api(P(), { method: 'DELETE' }); d.close(); S.people = await api('/profiles'); if (!S.people.length) return addPerson(); setPerson(S.people[0].id); go('home'); }) }, 'Delete')))); } }, 'Delete this person')),
    h('section.panel.stack', h('h2', 'Start from a resume'), h('p.soft', 'Choose a PDF, Word or text file and the profile below is filled in for you. LinkedIn works too: on your LinkedIn profile choose More, then Save to PDF, and add that file here.'), file, state, h('details', h('summary', 'Paste text instead'), h('div.stack', paste, h('div', h('button', { type: 'button', onclick: act(() => read({ body: { text: paste.value } }), 'Reading') }, 'Read this text'))))),
    h('section.panel.stack', h('h2', 'What to look for'), h('div.grid2', field('Job titles', inp('targetRoles', p.targetRoles.join('\n'), { area: true }), 'One on each line, such as DevOps Lead'), field('Locations', inp('locations', p.locations.join('\n'), { area: true }), 'One on each line, such as Raleigh, NC'),
      field('Needs visa sponsorship, now or later?', sel('sponsorship', p.sponsorship, yn), 'Only used to flag jobs that rule it out'), field('US citizen?', sel('citizen', p.citizen, yn), 'Only used to flag citizens-only jobs')), h('label.c', (F.remote = h('input', { type: 'checkbox', checked: p.remote, onchange: () => { dirty = true; } })), 'Include remote jobs in the US')),
    h('section.panel.stack', h('h2', 'About this person'), h('div.grid2', field('Full name', inp('name', p.name)), field('Headline', inp('headline', p.headline), 'The line under the name on the resume'), field('Email', inp('email', p.email, { type: 'email' })), field('Phone', inp('phone', p.phone)), field('Home location', inp('location', p.location)), field('Links', inp('links', p.links.join('\n'), { area: true, rows: 2 }), 'One on each line'), field('Team size', inp('teamSize', p.teamSize, { type: 'number', min: 0 }), 'How many people they lead. Leave empty if none.'), field('Years of experience', inp('yearsExperience', p.yearsExperience, { type: 'number', min: 0, max: 60 }), 'Leave empty to count from the job dates')), field('Summary', inp('summary', p.summary, { area: true, rows: 5 })), field('Skills', inp('skills', p.skills.join(', '), { area: true, rows: 4 }), 'Separated by commas. Only list what they could talk about in an interview.')),
    h('section.panel.stack', h('h2', 'Work history'), jobBox),
    h('section.panel.stack', h('h2', 'Projects, awards, certifications and education'), field('Projects', inp('projects', p.projects.join('\n'), { area: true }), 'One on each line. Work outside the job list, such as personal or volunteer projects.'), field('Awards', inp('awards', p.awards.join('\n'), { area: true }), 'One on each line, with the year and what it was for'), h('div.grid2', field('Certifications', inp('certifications', p.certifications.join('\n'), { area: true }), 'One on each line'), field('Education', inp('education', p.education.join('\n'), { area: true }), 'One on each line, with the degree'))),
    h('div.save.row', h('button.main', 'Save profile'), h('a.btn', { href: '#/jobs' }, 'Go to jobs'))));
  drawJobs(); S.leave = () => !dirty || confirm('Leave without saving the profile?');
}

// ---------- Dashboard ----------
const ago = (t) => { const d = Math.floor((Date.now() - new Date(t)) / 86400000); return d < 1 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`; };
async function homeView() {
  const d = await api(P('/dashboard')); const t = d.totals;
  const openJobs = (f) => () => { S.filter = { q: '', sector: '', outlook: '', stage: 'Not started', ...f }; go('jobs'); };
  const tile = (n, label, sub, onclick) => h('button.tile', { onclick }, h('span', label), h('span.big', n), h('span.small.soft', sub));
  // One measure each, so one color; every bar carries its own name and number.
  const bars = (rows, unit, onpick) => { const max = Math.max(1, ...rows.map((r) => r.n)); return h('ul.bars', rows.map((r) => { const inner = [h('span', r.name), h('span.track', r.n > 0 && h('span.bar', { style: `width:${(100 * r.n) / max}%` })), h('span.val', r.n)]; return h('li', { title: `${r.name}: ${r.n} ${unit}` }, onpick ? h('button.barrow', { onclick: () => onpick(r) }, inner) : h('div.barrow', inner)); })); };
  const anyApps = d.stages.some((s) => s.n);
  show(h('div.stack.home', h('div.row.between', h('div', h('h1', d.name ? `${d.name}'s job search` : 'Welcome'), h('p.soft', d.lastSearch ? `Last searched ${ago(d.lastSearch)}` : 'No search yet')), d.ready && h('button.main', { onclick: act(async () => { await api(P('/search'), { method: 'POST', body: {} }); go('jobs'); }) }, 'Search now')),
    h('section.panel', h('h2', 'Next steps'), d.todo.length ? h('ol.todo', d.todo.map((x) => h('li', h('a', { href: `#/${x.to}` }, x.text), h('span.small.soft', x.why)))) : h('p', { style: 'padding-top:8px' }, 'Nothing needs you right now.')),
    h('div.tiles', tile(t.good, 'Good matches', 'Not started yet', openJobs({ outlook: 'Good' })), tile(t.fair, 'Fair matches', 'Worth a look, not started yet', openJobs({ outlook: 'Fair' })), tile(t.sent, 'Applications sent', 'All time', () => go('applications')), tile(t.interviews, 'Interviews', t.offers ? `${t.offers} with an offer` : 'Including offers', () => go('applications'))),
    h('div.split', h('section.panel', h('div.row.between', h('h2', 'Best matches'), t.jobs > 0 && h('button.link', { onclick: openJobs({}) }, `See all ${t.jobs}`)), d.best.length ? d.best.map((j) => h('a.item', { href: `#/jobs/${j.id}` }, h('span.num', `${j.fit}%`), h('span', h('b', j.title), h('span.small.soft', [j.employer, j.location].filter(Boolean).join(', '))), tag(j.outlook))) : h('p.soft', { style: 'padding-top:8px' }, t.jobs ? 'No good or fair matches yet. Try more job titles, or add skills that were left out of the profile.' : 'Matches appear here after a search.')),
      h('section.panel', h('h2', 'Applications by stage'), anyApps ? bars(d.stages, 'applications', () => go('applications')) : h('p.soft', { style: 'padding-top:8px' }, 'Make a resume for a job to start tracking it here.')),
      d.gaps.length > 0 && h('section.panel', h('h2', 'Skills employers ask for that the profile lacks'), h('p.small.soft', `Number of jobs asking, out of ${d.compared} close to the chosen titles. Add one only if it is true.`), bars(d.gaps, 'jobs'), h('a', { href: '#/profile' }, 'Update the profile')),
      d.sectors.length > 0 && h('section.panel', h('h2', 'Good and fair matches by sector'), bars(d.sectors, 'jobs', (r) => openJobs({ sector: r.name, outlook: 'Good or Fair' })())))));
}

// ---------- Jobs ----------
let poll, checkPoll;
async function jobsView(jid) {
  const [p, jobs, search, check] = await Promise.all([api(P()), api(P('/jobs')), api(P('/search')), api(P('/check'))]);
  if (!p.targetRoles.length) return show(h('div.panel.stack', h('h1', 'Set up this person first'), h('p', 'Add a resume, the job titles to look for and the locations.'), h('div', h('a.btn.main', { href: '#/profile' }, 'Open the profile'))));
  const status = h('div'), aiBox = h('div.stack'), list = h('div.list'), detail = h('div');
  const drawList = () => {
    const f = S.filter; const seen = jobs.filter((j) => (!f.q || `${j.title} ${j.employer} ${j.location}`.toLowerCase().includes(f.q.toLowerCase())) && (!f.sector || j.sector === f.sector) && (!f.outlook || f.outlook.split(' or ').includes(j.outlook)) && (!f.stage || Boolean(j.status) === (f.stage === 'Started')));
    list.replaceChildren(...(seen.length ? seen.map((j) => h('a.item', { href: `#/jobs/${j.id}`, 'aria-current': j.id === jid && 'true' }, h('span.num', j.fit === null ? '–' : `${j.fit}%`), h('span', h('b', j.title), h('span.small.soft', [j.employer, j.location || (j.remote ? 'Remote' : '')].filter(Boolean).join(', ')), h('div.row', tag(j.outlook), j.ai && h('span.small.soft', 'AI checked'), j.closed && h('span.tag.Low', 'Closed'), j.status && h('span.small.soft', STATUS[j.status]))))) : [h('p.soft', { style: 'padding:16px' }, jobs.length ? 'No jobs match these filters.' : 'No jobs yet. Start a search, or add a job from its link.')]));
  };
  const unchecked = jobs.filter((j) => !j.ai && j.outlook !== 'Ruled out').length;
  const drawCheck = (c) => aiBox.replaceChildren(...(!S.me.ai ? (jobs.length ? [h('div.note.row.between', h('span', 'These scores compare keywords. AI can compare by meaning and show the proof.'), h('a', { href: '#/ai' }, 'Set up AI matching'))] : [])
    : c.running ? [h('div.note.stack', h('div.row.between', h('span', `AI is checking job ${Math.min(c.done + 1, c.total)} of ${c.total}`), h('button.link', { onclick: act(async () => { await api(P('/check'), { method: 'DELETE' }); toast('Stopping after the jobs in progress'); }) }, 'Stop')), h('progress', { max: c.total, value: c.done, 'aria-label': 'AI check progress' }))]
      : [c.total > 0 && h(`div.note${c.error ? '.warn' : ''}`, `AI checked ${c.checked} of ${c.total} jobs.${c.failed ? ` ${c.failed} did not work.` : ''}${c.error ? ` ${c.error}` : ''}`),
        unchecked > 0 && h('div.row', h('span.soft', 'Check the most promising jobs by meaning:'), [10, 25].map((n) => h('button', { onclick: act(async () => { const { total } = await api(P('/check'), { method: 'POST', body: { count: n } }); if (total) { drawCheck({ running: true, done: 0, total }); watchCheck(); } }) }, `Check ${Math.min(n, unchecked)} jobs`)).slice(0, unchecked > 10 ? 2 : 1))].filter(Boolean)));
  const watchCheck = () => { clearTimeout(checkPoll); checkPoll = setTimeout(async () => { try { const c = await api(P('/check')); if (!c.running) return jobsView(jid); drawCheck(c); watchCheck(); } catch (e) { toast(e.message); } }, 2000); };
  const drawStatus = (s) => status.replaceChildren(s.running ? h('div.note.stack', h('span', `Searching ${s.total ? `${s.done} of ${s.total}` : ''} employers and boards`), h('progress', { max: s.total || 1, value: s.done || 0, 'aria-label': 'Search progress' })) : s.error ? h('div.note.bad', s.error) : s.report ? report(s.report) : '');
  const watch = () => { clearTimeout(poll); poll = setTimeout(async () => { try { const s = await api(P('/search')); if (!s.running) return jobsView(jid); drawStatus(s); watch(); } catch (e) { toast(e.message); } }, 1200); };
  const opt = (k, label, all) => h('select', { 'aria-label': label, onchange: (e) => { S.filter[k] = e.target.value; drawList(); } }, h('option', { value: '' }, label), all.map((x) => h('option', { value: x, selected: S.filter[k] === x }, x === 'Unknown' ? 'Not scored' : x)));
  show(h('div.stack', h('div.row.between', h('div', h('h1', `Jobs for ${p.name || 'this person'}`), h('p.soft', `${p.targetRoles.join(', ')} in ${[...p.locations, ...(p.remote ? ['US remote'] : [])].join(', ')}`)), h('div.row', h('button', { onclick: addJob }, 'Add a job'), h('button.main', { disabled: search.running, onclick: act(async () => { await api(P('/search'), { method: 'POST', body: {} }); drawStatus({ running: true }); watch(); }) }, 'Search now'))), status, aiBox,
    h(`div.jobs${jid ? '.open' : ''}`, h('div.side.stack', h('input', { type: 'search', placeholder: 'Filter by title or employer', 'aria-label': 'Filter jobs', value: S.filter.q, oninput: (e) => { S.filter.q = e.target.value; drawList(); } }), h('div.grid2', { style: 'grid-template-columns:1fr 1fr' }, opt('sector', 'All sectors', [...S.me.sectors, 'Added by you']), opt('stage', 'Started or not', ['Not started', 'Started']), opt('outlook', 'Any outlook', ['Good or Fair', 'Good', 'Fair', 'Low', 'Unknown', 'Ruled out'])), list), detail)));
  drawStatus(search); drawCheck(check); drawList(); if (search.running) watch(); if (check.running) watchCheck();
  if (jid) await jobDetail(jid, detail, p); else detail.replaceChildren(h('div.panel.stack', h('h2', 'How to read the scores'), h('p', h('b', 'Fit '), 'is the share of the posting\'s requirements that the resume shows. Required items count most.'), h('p', h('b', 'Outlook '), 'is a rough guide to the chance of an interview. It weighs the fit, required gaps, age of the posting and any rule that shuts this person out. Nobody can promise an interview or an offer.')));
}
function report(rows) {
  const bad = rows.filter((r) => r.error), kept = rows.reduce((n, r) => n + r.kept, 0);
  return h('details.panel', { style: 'padding:8px 16px' }, h('summary', `${kept} matching jobs from ${rows.length - bad.length} places${bad.length ? `. ${bad.length} could not be searched` : ''}`), h('div.scroll', h('table', h('thead', h('tr', ['Place', 'Sector', 'Jobs read', 'Matches', 'Result'].map((x) => h('th', x)))), h('tbody', rows.map((r) => h('tr', h('td', r.name), h('td', r.sector), h('td', r.error ? '' : r.read), h('td', r.error ? '' : r.kept), h('td', r.error || (r.skipped ? `${r.skipped} postings did not open` : 'Searched'))))))));
}
function addJob() {
  const url = h('input', { type: 'url', placeholder: 'https://' }), title = h('input'), emp = h('input'), loc = h('input'), text = h('textarea', { rows: 8 });
  const send = (body) => act(async () => { const { id } = await api(P('/jobs'), { method: 'POST', body: body() }); d.close(); go(`jobs/${id}`); }, 'Reading');
  const d = dialog(h('div.stack', h('h2', 'Add a job'), h('p.soft', 'For a job you found anywhere else.'), field('Job link', url), h('div', h('button.main', { onclick: send(() => ({ url: url.value })) }, 'Read this link')), h('details', h('summary', 'Paste the description instead'), h('div.stack', field('Job title', title), field('Employer', emp), field('Location', loc), field('Full description', text), h('div', h('button.main', { onclick: send(() => ({ url: url.value, title: title.value, employer: emp.value, location: loc.value, text: text.value })) }, 'Add job')))), h('div', h('button', { onclick: () => d.close() }, 'Cancel'))));
}
async function jobDetail(jid, box, p) {
  const { job, score: s, application: a, outdated, closed } = await api(P(`/jobs/${jid}`)); const groups = [['req', 'Required'], ['pref', 'Preferred'], ['duty', 'The work']]; const word = { yes: 'Yes', partly: 'Partly', no: 'Not shown' }; const unclear = s.requirements.filter((r) => r.match === 'check');
  const ai = h('input', { type: 'checkbox', checked: S.me.ai });
  const own = async (skill) => {
    const pick = h('select', p.jobs.map((j, i) => h('option', { value: i }, [j.title, j.company].filter(Boolean).join(', ')))), what = h('textarea');
    const d = dialog(h('form.stack', { onsubmit: act(async () => { const q = structuredClone(p); delete q.id; if (!q.skills.includes(skill)) q.skills.push(skill); if (q.jobs[pick.value]) q.jobs[pick.value].bullets.push(what.value.trim()); await api(P(), { method: 'PUT', body: q }); d.close(); toast(`${skill} added to the profile`); jobsView(jid); }) }, h('h2', `Used ${skill}?`), h('p', 'Add it only if it is true. An interviewer may ask about it.'), p.jobs.length > 0 && field('Where', pick), field(`What did ${p.name || 'this person'} do with it?`, what, 'One sentence. It becomes a line in the work history.'), h('div.row', h('button', { type: 'button', onclick: () => d.close() }, 'Cancel'), h('button.main', 'Add to profile')))); what.required = true;
  };
  box.replaceChildren(h('article.panel.stack', h('a.back', { href: '#/jobs' }, 'Back to all jobs'),
    h('div', h('h2', { style: 'font-size:22px' }, job.title), h('p', [job.employer, job.location, job.remote && !/remote/i.test(job.location) && 'Remote'].filter(Boolean).join(', ')), h('p.soft.small', [job.pay, job.type, job.posted && `Posted ${day(job.posted)}`, !job.posted && job.postedText, job.closes && `Closes ${day(job.closes)}`].filter(Boolean).join('. '))),
    h('div.score', h('div', h('div.big', s.fit === null ? '–' : `${s.fit}%`), h('div.small.soft', 'fit')), h('div.stack', { style: 'gap:4px' }, h('div.row', h('b', 'Interview outlook'), tag(s.outlook)), s.reasons.map((r) => h('p.small', r)))),
    s.ai ? h('p.small.soft', 'AI compared every requirement by meaning. The proof under each one is copied from the profile. Read it yourself: AI can misjudge.')
      : S.me.ai ? h('div.note.row.between', h('span', outdated ? 'The profile or the posting changed since the AI check, so this score uses keywords.' : 'This score compares keywords.'), h('button', { onclick: act(async () => { await api(P(`/jobs/${jid}/check`), { method: 'POST', body: {} }); jobsView(jid); }, 'Checking, up to a minute or two') }, 'Check by meaning with AI')) : null,
    closed && h('div.note.warn', 'The employer no longer lists this job. Check the original posting before you spend time on it.'),
    s.terms.map((t) => h(`div.note${t.blocks ? '.bad' : ''}`, h('b', t.label), h('p.small', `"${t.quote}"`))),
    h('div.row', a ? h('a.btn.main', { href: `#/applications/${a.id}` }, 'Open the resume versions') : h('button.main', { onclick: act(async () => { const r = await api(P(`/jobs/${jid}/tailor`), { method: 'POST', body: { ai: ai.checked } }); if (r.note) toast(r.note); go(`applications/${r.id}`); }, S.me.ai ? 'Writing, this can take a minute or two' : 'Making the versions') }, 'Make resume versions'), link(job.url, 'See the original posting'), h('button.link', { onclick: act(async () => { await api(P(`/jobs/${jid}/hide`), { method: 'POST', body: {} }); go('jobs'); }) }, 'Hide this job')),
    !a && S.me.ai && h('label.c.small', ai, 'Let AI reword lines. Every rewrite is checked against the profile.'),
    s.skills.missing.length > 0 && h('div.stack', { style: 'gap:6px' }, h('h3', 'Asked for, but not in the resume'), h('p.small.soft', 'Choose one if it is true and was left out.'), h('div.chips', s.skills.missing.map((k) => h('button.small', { style: 'min-height:32px;padding:4px 10px', onclick: () => own(k) }, k)))),
    groups.map(([k, name]) => { const rows = s.requirements.filter((r) => r.kind === k && r.match !== 'check'); return rows.length > 0 && h('section', h('h3', { style: 'padding:8px 0' }, name), rows.map((r) => h('div.req', h(`span.tag.${r.match}`, word[r.match]), h('div', h('p', r.text), r.note && h('p.small.soft', r.note), r.evidence.map((e) => h('p.small.ev', `${e.from}: ${e.text}`)))))); }),
    unclear.length > 0 && h('details', h('summary', `${unclear.length} more to check yourself`), h('p.small.soft', 'A resume can not answer these, so they are not in the score.'), h('ul', unclear.map((r) => h('li.small', r.text)))),
    h('details', h('summary', 'Full description'), h('p.desc', job.description))));
  if (matchMedia('(max-width:860px)').matches) scrollTo(0, 0);
}

// ---------- Applications ----------
async function appsView() {
  const rows = await api(P('/applications'));
  show(h('div.stack', h('h1', 'Applications'), rows.length ? h('div.panel.scroll', h('table', h('thead', h('tr', ['Job', 'Status', 'Last change'].map((x) => h('th', x)))), h('tbody', rows.map((r) => h('tr', h('td', h('a', { href: `#/applications/${r.id}` }, r.title), h('div.small.soft', [r.employer, r.location].filter(Boolean).join(', '))), h('td', STATUS[r.status], r.closed && ['draft', 'approved'].includes(r.status) && h('div.small.soft', 'No longer listed')), h('td', day(r.updated))))))) : h('div.panel.stack', h('p', 'Nothing here yet. Open a job and choose "Make resume versions".'), h('div', h('a.btn.main', { href: '#/jobs' }, 'Go to jobs')))));
}
async function appView(id, pickKey) {
  const a = await api(P(`/applications/${id}`)); const sent = !['draft', 'approved'].includes(a.status); const key = pickKey || a.chosen || a.variants[0].key; const v = a.variants.find((x) => x.key === key); const base = `/api${P(`/applications/${id}`)}/resume.pdf?v=${key}`;
  const setStatus = (status) => act(async () => { await api(P(`/applications/${id}/status`), { method: 'POST', body: { status } }); toast(`Marked as ${STATUS[status].toLowerCase()}`); appView(id); });
  const approve = () => {
    const ok = h('input', { type: 'checkbox' }); const yes = h('button.main', { disabled: true, onclick: act(async () => { await api(P(`/applications/${id}/approve`), { method: 'POST', body: { variant: key, confirm: true } }); d.close(); toast('Approved'); await appView(id); scrollTo(0, 0); }) }, 'Approve'); ok.onchange = () => { yes.disabled = !ok.checked; };
    const d = dialog(h('div.stack', h('h2', 'Approve this application?'), h('p', `${a.job.title} at ${a.job.employer}, with the "${v.name}" resume.`), h('label.c', ok, 'I read this resume and everything in it is true.'), h('p.small.soft', 'Nothing is sent now. The employer\'s form opens for you to send.'), h('div.row', h('button', { onclick: () => d.close() }, 'Not yet'), yes)));
  };
  const step = sent ? h('div.panel.stack', h('div.row.between', h('h2', STATUS[a.status]), h('div.row', ['interview', 'offer', 'rejected', 'withdrawn'].filter((x) => x !== a.status).map((x) => h('button', { onclick: setStatus(x) }, STATUS[x])))))
    : a.approved ? h('div.panel.stack', h('h2', 'Approved. Now send it yourself.'), h('p', 'Download the resume, attach it on the employer\'s form and answer their questions. Then come back and mark it as applied.'), h('div.row', h('a.btn.main', { href: `/api${P(`/applications/${id}`)}/resume.pdf?v=${a.chosen}&download=1` }, 'Download the approved resume'), /^https:/.test(a.job.applyUrl || a.job.url || '') ? h('a.btn', { href: a.job.applyUrl || a.job.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open the employer\'s form') : h('span.soft', 'This job was added without a link.'), h('button', { onclick: setStatus('applied') }, 'I sent it')))
      : null;
  const redo = () => act(async () => { const r = await api(P(`/jobs/${a.job.id}/tailor`), { method: 'POST', body: { ai: S.me.ai } }); toast(r.note || 'Made again from the current profile'); appView(id); }, 'Making them again');
  const kinds = { changed: 'Reworded', moved: 'Moved', removed: 'Left out' };
  show(h('div.stack', h('div', h('a', { href: `#/jobs/${a.job.id}` }, 'Back to the job'), h('h1', a.job.title), h('p.soft', [a.job.employer, a.job.location].filter(Boolean).join(', '))), step, a.closed && !sent && h('div.note.warn', 'The employer no longer lists this job. Check the original posting before you apply.'), a.lapsed && h('div.note.warn', 'The contact details or the posting changed after you approved this. Read it and approve it again.'),
    h('div.variants', a.variants.map((x) => h('button.variant', { 'aria-pressed': String(x.key === key), onclick: () => appView(id, x.key) }, h('b', x.name), h('span.small', x.use), h('span.small.soft', `${x.coverage.shown.length} of ${x.coverage.wanted} skills in the posting are named`), x.key === a.chosen && a.approved && h('span', h('span.tag.Good', 'Approved'))))),
    (v.warnings || []).length > 0 && h('div.note.warn.stack', h('b', 'Check the summary for this job'), v.warnings.map((w) => h('p.small', `"${w.text}" ${w.why}`))),
    v.coverage.missing.length > 0 && h('p.small', h('b', 'Not claimed, because the profile does not show it: '), v.coverage.missing.join(', ')),
    h('div.split', h('section.panel', h('div.row.between', h('h2', 'What changed from the original'), !sent && h('button.link', { onclick: redo() }, 'Make again')), h('p.small.soft', { style: 'padding:4px 0 10px' }, v.ai ? 'AI reworded some lines. Each number, skill and name was checked against the profile, but read them yourself: a check cannot catch every change in meaning.' : 'No AI wording was used. Lines were chosen and put in order from the original. The summary may also give the team size or years from the profile.'),
      v.changes.length ? v.changes.map((c) => h('div.chg', h('div.row.between', h('b.small', c.part), h('span.tag', kinds[c.kind])), c.before && c.kind !== 'moved' && h('del.small', c.before), c.after && h('ins.small', c.after), c.note && h('span.small.soft', c.note))) : h('p', 'Nothing. This version matches the original.'),
      v.rejected.length > 0 && h('details', h('summary', `${v.rejected.length} AI rewrites were refused`), v.rejected.map((r) => h('div.chg', h('span.small', r.text), h('span.small.soft', `Refused: ${r.why}. Your own wording was kept.`))))),
    h('section.stack', h('iframe', { src: base, title: `Resume, ${v.name}` }), h('div.row', !sent && !(a.approved && key === a.chosen) && h('button.main', { onclick: approve }, 'Approve this version'), h('a.btn', { href: `${base}&download=1` }, 'Download PDF')))),
    h('details', h('summary', 'History'), h('ul', a.history.map((x) => h('li.small', `${new Date(x.at).toLocaleString()}: ${x.what}`))))));
}

// ---------- Places ----------
async function placesView() {
  const [p, { sources, outside }] = await Promise.all([api(P()), api(P('/sources'))]); const skip = new Set(p.skipSources);
  const flip = (id) => async (e) => { e.target.checked ? skip.delete(id) : skip.add(id); const q = { ...p, skipSources: [...skip] }; delete q.id; try { await api(P(), { method: 'PUT', body: q }); } catch (err) { toast(err.message); } };
  const open = (o) => h('a.btn', { href: o.url, target: '_blank', rel: 'noopener noreferrer' }, o.name);
  const name = h('input', { required: true }), url = h('input', { type: 'url', required: true, placeholder: 'https://' }), sector = h('select', S.me.sectors.map((x) => h('option', x)));
  show(h('div.stack', h('h1', 'Where to search'), h('form.panel.stack', { onsubmit: act(async () => { const r = await api('/sources', { method: 'POST', body: { name: name.value, url: url.value, sector: sector.value } }); toast(`Added. Jobs will be read from ${r.board}.`); placesView(); }, 'Checking the page') }, h('h2', 'Add any employer'), h('p.soft', 'Paste the address of its careers page. It works when the site runs on Workday, Greenhouse, Lever, Ashby or SmartRecruiters, or publishes its jobs for search engines.'), h('div.grid2', field('Employer', name), field('Careers page', url), field('Sector', sector)), h('div', h('button.main', 'Add employer'))),
    S.me.sectors.map((sec) => { const rows = sources.filter((s) => s.sector === sec); return rows.length > 0 && h('section.panel.stack', h('h2', sec), h('div.grid2', rows.map((s) => h('div.row', h('label.c', h('input', { type: 'checkbox', checked: !skip.has(s.id), onchange: flip(s.id) }), s.name), link(s.url, h('span.small', 'Open')), s.needsKey && h('span.small.soft', 'Needs a free key, see the README'), s.own && h('button.link.small', { onclick: act(async () => { await api(`/sources/${s.id}`, { method: 'DELETE' }); placesView(); }) }, 'Remove'))))); }),
    h('section.panel.stack', h('h2', 'Sites to open yourself'), h('p.soft', 'These sites have no job feed, or check that a visitor is a person, so the app does not search them. They open with your search filled in where possible. Bring a job back here with "Add a job".'), h('div.row', outside.filter((o) => !o.local).map(open)), outside.some((o) => o.local) && h('h3', 'Large employers in the states you chose'), h('div.row', outside.filter((o) => o.local).map(open)))));
}

// ---------- AI ----------
async function aiView() {
  const a = await api('/ai'); const usd = (n) => `$${n.toFixed(2)}`;
  const key = h('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: a.own ? `Saved, ends in ${a.ending}` : 'sk-ant-', required: !a.own }), monthly = h('input', { type: 'number', min: 1, max: 1000, step: 1, value: a.monthly, required: true });
  const auto = h('select', [[10, 'The 10 most promising new jobs'], [25, 'The 25 most promising new jobs'], [0, 'None. I will choose jobs myself.']].map(([v, t]) => h('option', { value: v, selected: v === a.auto }, t)));
  const steps = h('ol', h('li', link('https://platform.claude.com/', 'Sign in to the Claude Console'), ' or create an account. It is separate from a Claude chat subscription.'), h('li', link('https://platform.claude.com/spending/billing', 'Buy credit on the Billing page'), '. The smallest purchase is $5.'), h('li', link('https://platform.claude.com/keys/api-keys', 'Create a key on the API keys page'), '. For Scope, pick a workspace, not Organization.'), h('li', 'Copy the key, paste it below and save. Do not send it to anyone.'));
  show(h('div.stack', h('h1', 'AI matching'), h('p', 'Claude reads each posting, judges every requirement by meaning, and points to the line in the profile that proves it. It also rewords resume lines and reads resume files.'),
    a.on && h('div.note.row.between', h('b', a.own ? 'AI matching is on' : 'AI matching is on, with the key in this app\'s settings file'), h('span', `About ${usd(a.spent)} used this month${a.own ? ` of ${usd(a.monthly)}` : ''}`)),
    a.own ? h('details.panel', h('summary', 'How to get a new key'), steps) : h('section.panel.stack', h('h2', 'Get a key'), steps),
    h('form.panel.stack', { onsubmit: act(async () => { await api('/ai', { method: 'PUT', body: { key: key.value, monthly: Number(monthly.value), auto: Number(auto.value) } }); key.value = ''; S.me = await api('/me'); toast('Saved. AI matching is on.'); aiView(); }, 'Checking the key') }, h('h2', a.own ? 'Settings' : 'Add the key'),
      field('Claude API key', key, a.own ? 'Leave empty to keep the saved key.' : 'It is checked with Claude for free, then kept on the computer that runs Job Finder.'), h('div.grid2', field('Monthly limit in US dollars', monthly, 'AI stops when its estimated cost reaches this. Jobs already in progress can go slightly over.'), field('After each search, check', auto, 'Uses credit each time')),
      h('p.small.soft', 'Expect roughly 5 to 15 cents for each job. The exact cost depends on the length of the posting and the resume, and your Claude Console shows the real charge.'),
      h('div.row', h('button.main', 'Save'), a.own && h('button', { type: 'button', onclick: act(async () => { await api('/ai', { method: 'DELETE' }); S.me = await api('/me'); toast('Key removed'); aiView(); }) }, 'Remove the key'))),
    h('section.panel.stack', h('h2', 'What is shared'), h('p', 'To match jobs and reword lines, the posting, job titles wanted, work history, skills, awards and education go to Anthropic, which runs Claude. Name, email and phone are left out unless they appear inside those parts. Reading a resume file sends the whole file\'s text.'), h('p', 'The key is stored encrypted, but the app can unlock it on this computer. So could anyone who can open the app\'s data folder, which also holds the resumes.'))));
}

// ---------- Account ----------
function accountView() {
  const old = h('input', { type: 'password', autocomplete: 'current-password', required: true }), next = h('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: 10 }), del = h('input', { type: 'password', autocomplete: 'off', required: true });
  show(h('div.stack', h('h1', 'Account'), h('p.soft', S.me.user.email),
    h('form.panel.stack', { onsubmit: act(async () => { await api('/password', { method: 'POST', body: { password: old.value, next: next.value } }); old.value = next.value = ''; toast('Password changed. Other devices were signed out.'); }) }, h('h2', 'Change password'), h('div.grid2', field('Current password', old), field('New password', next, 'At least 10 characters')), h('div', h('button.main', 'Change password'))),
    h('section.panel.stack', h('h2', 'Download your data'), h('p.soft', 'Every profile, application and resume version in one file.'), h('div', h('a.btn', { href: '/api/export', download: 'job-finder-data.json' }, 'Download'))),
    h('form.panel.stack', { onsubmit: act(async () => { await api('/me', { method: 'DELETE', body: { password: del.value } }); localStorage.removeItem('pid'); location.hash = ''; boot(); }) }, h('h2', 'Delete this account'), h('p.soft', 'Removes everyone in it, with their resumes and applications. This cannot be undone.'), field('Password', del), h('div', h('button', 'Delete account'))), h('p.small', h('a', { href: '#/privacy' }, 'Privacy notice'), ' · ', h('a', { href: '#/terms' }, 'Terms of use'))));
}

// ---------- Start ----------
let last = '';
async function route() {
  const [, open, token] = location.hash.split('/'); const page = { privacy: privacyView, terms: termsView, reset: token && (() => resetView(token)), confirm: token && (() => confirmView(token)) }[open];
  if (page && !(S.leave && !S.leave())) { S.leave = null; last = location.hash; return page(); }
  if (!S.me?.user) return auth();
  if (S.me.mail && !S.me.user.confirmed) return waitingView();
  if (S.leave && !S.leave()) { history.replaceState(null, '', last); return; }
  S.leave = null; clearTimeout(poll); clearTimeout(checkPoll); last = location.hash; const [, at = 'home', id] = location.hash.split('/'); drawBar(at || 'home');
  try { await ({ home: homeView, jobs: () => jobsView(id), applications: () => (id ? appView(id) : appsView()), profile: profileView, places: placesView, ai: aiView, account: accountView }[at] || homeView)(); if (!id) scrollTo(0, 0); }
  catch (e) { if (e.status === 401) return boot(); show(h('div.panel.stack', h('p', e.message), h('div', h('a.btn', { href: '#/jobs' }, 'Go to jobs')))); }
}
async function boot() {
  try { S.me = await api('/me'); } catch (e) { return show(h('div.panel', e.message)); }
  if (/^#\/(privacy|terms|reset|confirm)\b/.test(location.hash) && (!S.me.user || /reset|confirm/.test(location.hash))) return route();
  if (!S.me.user) return auth(!localStorage.getItem('pid'));
  if (S.me.mail && !S.me.user.confirmed) return route();
  S.people = await api('/profiles'); if (!S.people.length) { const { id } = await api('/profiles', { method: 'POST', body: {} }); S.people = await api('/profiles'); setPerson(id); location.hash = '#/profile'; }
  if (!S.people.some((x) => x.id === S.pid)) setPerson(S.people[0].id); route();
}
addEventListener('hashchange', route); boot();
