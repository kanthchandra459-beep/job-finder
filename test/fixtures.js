// Made-up people and postings.
export const RESUME = `PRIYA SAMPLE
DevOps Engineer Lead | Cloud Platform Delivery Manager
Cary, NC | (919) 555-0142 | priya@example.com | linkedin.com/in/priya-sample

SUMMARY
DevOps lead with 9 years in enterprise IT. Runs Azure platform delivery for insurance clients.
Known for calm production releases.

SKILLS
Cloud: Azure, AKS, Terraform
Delivery: Jenkins, Azure DevOps, Jira, Python

PROFESSIONAL EXPERIENCE
DevOps Engineer Lead                         Mar 2021 - Present
Example Insurance Co | Raleigh, NC
• Organised the weekly office newsletter.
• Led a team of 5 engineers delivering CI/CD pipelines for 40 applications.
• Cut release time by 60% by moving builds from Jenkins to Azure DevOps and
  standardising Terraform modules.
• Moved 12 services to Kubernetes with no customer downtime.
Cloud Engineer                               Jun 2017 - Feb 2021
Sample Health Systems | Durham, NC
• Built Azure landing zones with Terraform under HIPAA rules.
• Wrote Python scripts that patched 300 Linux servers.

AWARDS
• Delivery Excellence Award, 2023
• Star Performer, 2022

EDUCATION
B.Tech, Computer Science, 2016
`;

export const POSTING = `About the role
You will run our cloud platform.
Responsibilities:
• Lead a team of engineers who run Kubernetes and CI/CD
• Own Terraform standards
Requirements:
• 7+ years of experience with cloud platforms such as Azure or AWS
• Strong Terraform and Kubernetes skills
• Bachelor's degree or equivalent experience
• Snowflake administration
Preferred:
• Python scripting
Benefits:
• Kubernetes themed mugs
We are unable to sponsor visas for this position.`;

export const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

// Stands in for the job boards.
export function fakeBoards(url, init = {}) {
  const u = String(url);
  if (u.includes('nc.wd108') && init.method === 'POST') return reply({ total: 2, jobPostings: JSON.parse(init.body).offset ? [] : [
    { title: 'DevOps Lead', externalPath: '/job/Wake-County/DevOps-Lead_1', locationsText: 'Wake County', postedOn: 'Posted Today' },
    { title: 'Park Ranger', externalPath: '/job/Asheville/Park-Ranger_2', locationsText: 'Asheville' }] });
  if (u.includes('nc.wd108')) return reply({ jobPostingInfo: { jobDescription: `<p>${POSTING.replace(/\n• /g, '</p><li>').replace(/\n/g, '</p><p>')}</p>`, location: 'Raleigh, NC', startDate: new Date().toISOString().slice(0, 10), externalUrl: 'https://nc.wd108.myworkdayjobs.com/NC_Careers/job/DevOps-Lead_1' } });
  if (u.includes('gohealthuc')) return new Response('<html>Security Check</html>', { status: 429, headers: { 'cf-mitigated': 'challenge' } });
  if (u.includes('boards/cloudbeds/')) return reply({ jobs: [
    { id: 1, title: 'Senior DevOps Engineer', location: { name: 'Remote - US' }, absolute_url: 'https://job-boards.greenhouse.io/cloudbeds/jobs/1', content: '&lt;h3&gt;Requirements&lt;/h3&gt;&lt;ul&gt;&lt;li&gt;Kubernetes&lt;/li&gt;&lt;li&gt;AWS and Golang&lt;/li&gt;&lt;li&gt;Datadog&lt;/li&gt;&lt;li&gt;Python&lt;/li&gt;&lt;/ul&gt;', first_published: '2026-12-20' },
    { id: 2, title: 'DevOps Engineer', location: { name: 'Remote - India' }, absolute_url: 'https://x', content: 'x' }] });
  return reply({}, 503);
}

// Stands in for Claude. Some of its answers are wrong on purpose.
export const claude = { calls: [], stop: 'end_turn', status: 200, fail: '' };
export function fakeClaude(url, init) {
  const key = new Headers(init.headers).get('authorization').replace('Bearer ', ''); const u = String(url);
  if (key.endsWith('bad')) return reply({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, 401);
  if (u.includes('/v1/models/')) return reply({ type: 'model', id: 'claude-opus-5-6', display_name: 'Claude Opus 5.6' });
  const body = JSON.parse(init.body); claude.calls.push({ key, body });
  if (claude.status !== 200) return reply({ type: 'error', error: { type: 'invalid_request_error', message: claude.fail } }, claude.status);
  const text = [body.messages[0].content].flat().map((b) => b.text || '').join('\n'); const line = (re) => Number(text.match(new RegExp(`\\[(\\d+)\\] [^\\n]*${re}`))?.[1] ?? 999);
  if (typeof body.messages[0].content === 'string') return reply({ id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_reason: 'end_turn', content: [{ type: 'text', text: claude.resume || '{}' }], usage: { input_tokens: 1, output_tokens: 1 } });
  const answer = { role: 'same', requirements: [
    { quote: 'Lead a team of engineers who run Kubernetes and CI/CD', kind: 'duty', match: 'yes', proof: [line('Led a team of 5')], note: 'Leads five engineers.' },
    { quote: 'Strong Terraform and Kubernetes skills', kind: 'req', match: 'yes', proof: [line('Terraform modules'), line('12 services')], note: '' },
    { quote: '7+ years of experience with cloud platforms such as Azure or AWS', kind: 'req', match: 'yes', proof: [line('landing zones')], note: '' },
    { quote: 'Snowflake administration', kind: 'req', match: 'yes', proof: [999], note: 'Trust me.' },
    { quote: 'Python scripting', kind: 'pref', match: 'yes', proof: [line('Python scripts')], note: '' },
    { quote: 'Ten years of Rust', kind: 'req', match: 'yes', proof: [0], note: 'This is not in the posting.' }] };
  return reply({ id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_reason: claude.stop, content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text: JSON.stringify(answer) }], usage: { input_tokens: 1000, cache_creation_input_tokens: 2000, cache_read_input_tokens: 0, output_tokens: 3000 } });
}
