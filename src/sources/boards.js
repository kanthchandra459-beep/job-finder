// Public job feeds that employers' own careers pages run on. Each entry has:
//   match(text)  finds a board address in a web address or page and returns its settings
//   full         list() returns every opening, so a job that is missing from it has closed
//   list(cfg, query) returns jobs, with text() for the description because most jobs never need it; a job without a description is completed by detail()
import { fetchFeed, fetchJson } from '../net.js';
import { htmlToText } from '../text.js';

const enc = encodeURIComponent;
const iso = (d) => { const t = new Date(d); return d && !isNaN(t) ? t.toISOString().slice(0, 10) : ''; };
// Country codes such as DE or IN look like US states, so other countries are spelled out.
const countries = new Intl.DisplayNames(['en'], { type: 'region' });
const country = (c) => (/^[a-z]{2}$/i.test(c || '') ? (/^us$/i.test(c) ? 'US' : countries.of(c.toUpperCase())) : c);
const RESERVED = new Set(['embed', 'v1', 'api', 'jobs', 'www', 'wday', 'job-board', 'posting-api']);
const slug = (m) => (m && !RESERVED.has(m[1].toLowerCase()) ? { slug: m[1] } : null);

export const boards = {
  greenhouse: {
    label: 'Greenhouse', full: true,
    match: (t) => slug(t.match(/greenhouse\.io\/embed\/job_(?:board|app)(?:\/js)?\?(?:[^"'\s?]{0,300}?&(?:amp;)?)?for=([\w-]+)/i)
      || t.match(/boards-api\.greenhouse\.io\/v1\/boards\/([\w-]+)/i)
      || t.match(/(?:job-boards|boards)(?:\.eu)?\.greenhouse\.io\/([\w-]+)/i)),
    url: (c) => `https://job-boards.greenhouse.io/${c.slug}`,
    async list(c) {
      const r = await fetchFeed(`https://boards-api.greenhouse.io/v1/boards/${enc(c.slug)}/jobs?content=true`);
      return (r.jobs || []).map((j) => ({
        ref: String(j.id), title: j.title, location: j.location?.name || '', url: j.absolute_url, applyUrl: j.absolute_url,
        posted: iso(j.first_published || j.updated_at), text: () => htmlToText(j.content),
      }));
    },
  },
  lever: {
    label: 'Lever', full: true,
    match: (t) => slug(t.match(/jobs\.lever\.co\/([\w.-]+)/i)),
    url: (c) => `https://jobs.lever.co/${c.slug}`,
    async list(c) {
      const r = await fetchFeed(`https://api.lever.co/v0/postings/${enc(c.slug)}?mode=json`);
      return (r || []).map((j) => ({
        ref: j.id, title: j.text, location: (j.categories?.allLocations || [j.categories?.location]).filter(Boolean).join('; '),
        remote: j.workplaceType === 'remote', url: j.hostedUrl, applyUrl: j.applyUrl || j.hostedUrl, posted: iso(j.createdAt),
        type: j.categories?.commitment || '',
        pay: j.salaryRange?.min ? `${j.salaryRange.currency || ''} ${j.salaryRange.min} to ${j.salaryRange.max}`.trim() : '',
        text: () => [htmlToText(j.description), ...(j.lists || []).map((l) => `${l.text}\n${htmlToText(l.content)}`), htmlToText(j.additional)].filter(Boolean).join('\n\n'),
      }));
    },
  },
  ashby: {
    label: 'Ashby', full: true,
    match: (t) => slug(t.match(/jobs\.ashbyhq\.com\/([\w.%-]+)/i)),
    url: (c) => `https://jobs.ashbyhq.com/${c.slug}`,
    async list(c) {
      const r = await fetchFeed(`https://api.ashbyhq.com/posting-api/job-board/${enc(decodeURIComponent(c.slug))}?includeCompensation=true`);
      return (r.jobs || []).filter((j) => j.isListed !== false).map((j) => ({
        ref: j.id, title: j.title, location: [j.location, ...(j.secondaryLocations || []).map((l) => l.location)].filter(Boolean).join('; '),
        remote: j.workplaceType ? j.workplaceType === 'Remote' : Boolean(j.isRemote), // isRemote is also set on hybrid jobs
         url: j.jobUrl, applyUrl: j.applyUrl || j.jobUrl, posted: iso(j.publishedAt), type: j.employmentType || '',
        pay: j.compensation?.compensationTierSummary || '', text: () => j.descriptionPlain || htmlToText(j.descriptionHtml),
      }));
    },
  },
  smartrecruiters: {
    label: 'SmartRecruiters',
    match: (t) => slug(t.match(/(?:careers|jobs)\.smartrecruiters\.com\/([\w-]+)/i)),
    url: (c) => `https://careers.smartrecruiters.com/${c.slug}`,
    async list(c, { terms }) {
      const seen = new Map();
      for (const q of terms.slice(0, 3)) {
        const r = await fetchJson(`https://api.smartrecruiters.com/v1/companies/${enc(c.slug)}/postings?limit=100&q=${enc(q)}`);
        for (const j of r.content || []) {
          seen.set(j.id, {
            ref: j.id, title: j.name, location: [j.location?.city, j.location?.region, country(j.location?.country)].filter(Boolean).join(', '),
            remote: Boolean(j.location?.remote), url: `https://jobs.smartrecruiters.com/${enc(c.slug)}/${enc(j.id)}`, posted: iso(j.releasedDate), type: j.typeOfEmployment?.label || '',
          });
        }
      }
      return [...seen.values()];
    },
    async detail(c, job) {
      const r = await fetchJson(`https://api.smartrecruiters.com/v1/companies/${enc(c.slug)}/postings/${enc(job.ref)}`);
      const s = r.jobAd?.sections || {};
      return {
        applyUrl: r.applyUrl || job.url,
        description: ['jobDescription', 'qualifications', 'additionalInformation'].map((k) => s[k] && `${s[k].title || ''}\n${htmlToText(s[k].text)}`).filter(Boolean).join('\n\n'),
      };
    },
  },
  workday: {
    label: 'Workday',
    match(t) {
      const m = t.match(/https?:\/\/([\w-]+)\.(wd\d+)\.myworkdayjobs\.com\/(?:wday\/cxs\/[\w-]+\/)?(?:[a-z]{2}-[A-Z]{2}\/)?([\w-]+)/);
      return m && !RESERVED.has(m[3].toLowerCase()) && m[3].toLowerCase() !== 'search' ? { tenant: m[1], shard: m[2], site: m[3] } : null;
    },
    url: (c) => `https://${c.tenant}.${c.shard}.myworkdayjobs.com/${c.site}`,
    base: (c) => `https://${c.tenant}.${c.shard}.myworkdayjobs.com/wday/cxs/${c.tenant}/${c.site}`,
    async list(c, { terms }) {
      const seen = new Map();
      for (const searchText of terms.slice(0, 4)) {
        for (let offset = 0; offset < 40; offset += 20) { // pages hold 20 at most
          const r = await fetchJson(`${this.base(c)}/jobs`, { method: 'POST', body: { appliedFacets: {}, limit: 20, offset, searchText } });
          for (const j of r.jobPostings || []) {
            if (!j.externalPath) continue;
            seen.set(j.externalPath, {
              ref: j.externalPath, title: j.title, location: j.locationsText || '', url: this.url(c) + j.externalPath,
              postedText: j.postedOn || '', type: j.timeType || '',
            });
          }
          if ((r.jobPostings || []).length < 20) break;
        }
      }
      return [...seen.values()];
    },
    async detail(c, job) {
      const j = (await fetchJson(this.base(c) + job.ref)).jobPostingInfo || {};
      return {
        description: htmlToText(j.jobDescription), location: [j.location, ...(j.additionalLocations || [])].filter(Boolean).join('; ') || job.location,
        remote: /remote/i.test(j.remoteType || '') && !/hybrid/i.test(j.remoteType || ''), type: j.timeType || job.type, posted: iso(j.startDate), applyUrl: j.externalUrl || job.url,
      };
    },
  },
  usajobs: {
    label: 'USAJOBS',
    match: () => null,
    url: () => 'https://www.usajobs.gov',
    ready: () => Boolean(process.env.USAJOBS_API_KEY && process.env.USAJOBS_EMAIL),
    async list(c, { terms, locations, remote }) {
      if (!this.ready()) throw new Error('Needs a free USAJOBS key in the settings file.');
      const seen = new Map();
      const places = [...(locations.length ? [`&LocationName=${enc(locations.join(';'))}`] : []), ...(remote ? ['&RemoteIndicator=True'] : [])];
      for (const q of terms.slice(0, 3)) for (const place of places.length ? places : ['']) {
        const r = await fetchJson(`https://data.usajobs.gov/api/Search?Keyword=${enc(q)}&ResultsPerPage=50${place}`, {
          headers: { 'User-Agent': process.env.USAJOBS_EMAIL, 'Authorization-Key': process.env.USAJOBS_API_KEY },
        });
        for (const { MatchedObjectId, MatchedObjectDescriptor: d } of r.SearchResult?.SearchResultItems || []) {
          const u = d.UserArea?.Details || {}; const pay = d.PositionRemuneration?.[0];
          seen.set(MatchedObjectId, {
            ref: String(MatchedObjectId), title: d.PositionTitle, employer: d.OrganizationName, location: d.PositionLocationDisplay || '',
            remote: u.RemoteIndicator === true, url: d.PositionURI, applyUrl: d.ApplyURI?.[0] || d.PositionURI, posted: iso(d.PublicationStartDate), closes: iso(d.ApplicationCloseDate),
            type: d.PositionSchedule?.[0]?.Name || '', pay: pay ? `$${pay.MinimumRange} to $${pay.MaximumRange} ${pay.Description || ''}`.trim() : '',
            description: [u.JobSummary, 'Responsibilities', ...[].concat(u.MajorDuties || []).map((x) => `• ${x}`), 'Requirements', u.Requirements, 'Qualifications', d.QualificationSummary, u.Education].filter(Boolean).map(htmlToText).join('\n'),
          });
        }
      }
      return [...seen.values()];
    },
  },
};

export function detectBoard(text) {
  for (const [kind, b] of Object.entries(boards)) {
    const cfg = b.match(text);
    if (cfg) return { kind, ...cfg };
  }
  return null;
}
