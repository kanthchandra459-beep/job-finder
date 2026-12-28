// Employers searched out of the box. Anyone can add more by careers page address.
const wd = (id, name, sector, tenant, shard, site, area = 'US') => ({ id, name, sector, area, kind: 'workday', tenant, shard, site });
const gh = (id, name, sector, slug = id) => ({ id, name, sector, area: 'US', kind: 'greenhouse', slug });
const lv = (id, name, sector, slug) => ({ id, name, sector, area: 'US', kind: 'lever', slug });

export const SECTORS = ['Government', 'Healthcare', 'Technology and products', 'Finance and insurance', 'Other'];

export const directory = [
  wd('nc-state', 'State of North Carolina', 'Government', 'nc', 'wd108', 'NC_Careers', 'NC'),
  wd('or-state', 'State of Oregon', 'Government', 'oregon', 'wd5', 'SOR_External_Career_Site', 'OR'),
  { id: 'usajobs', name: 'US federal government (USAJOBS)', sector: 'Government', area: 'US', kind: 'usajobs' },

  wd('advocate', 'Advocate Health (Atrium Health)', 'Healthcare', 'aah', 'wd115', 'External'),
  wd('cvs', 'CVS Health', 'Healthcare', 'cvshealth', 'wd1', 'CVS_Health_Careers'),
  wd('cardinal', 'Cardinal Health', 'Healthcare', 'cardinalhealth', 'wd1', 'EXT'),
  wd('mckesson', 'McKesson', 'Healthcare', 'mckesson', 'wd3', 'External_Careers'),
  wd('bd', 'BD (Becton Dickinson)', 'Healthcare', 'bdx', 'wd1', 'EXTERNAL_CAREER_SITE_USA'),
  wd('healthcatalyst', 'Health Catalyst', 'Healthcare', 'healthcatalyst', 'wd5', 'healthcatalystcareers'),
  wd('marathon', 'Marathon Health', 'Healthcare', 'marathonhealth', 'wd501', 'Marathon-Health-Careers'),
  wd('gohealth', 'GoHealth Urgent Care', 'Healthcare', 'gohealthuc', 'wd12', 'external'),
  gh('oshihealth', 'Oshi Health', 'Healthcare'),
  gh('waymark', 'Waymark', 'Healthcare'),
  lv('accompany', 'Accompany Health', 'Healthcare', 'AccompanyHealth'),

  wd('workday', 'Workday', 'Technology and products', 'workday', 'wd5', 'Workday'),
  gh('cloudbeds', 'Cloudbeds', 'Technology and products'),
  gh('zetaglobal', 'Zeta Global', 'Technology and products'),
  gh('armada', 'Armada', 'Technology and products'),
  gh('gp', 'G-P (Globalization Partners)', 'Technology and products', 'globalizationpartners'),
  gh('torq', 'Torq', 'Technology and products'),
  gh('trace3', 'Trace3', 'Technology and products'),

  wd('humana', 'Humana', 'Finance and insurance', 'humana', 'wd5', 'Humana_External_Career_Site'),
  wd('bcbsnc', 'Blue Cross NC', 'Finance and insurance', 'bcbsnc', 'wd5', 'BCBSNC', 'NC'),
  wd('alight', 'Alight', 'Finance and insurance', 'alight', 'wd5', 'Careers'),
  gh('topstep', 'Topstep', 'Finance and insurance', 'topsteptrader'),

  wd('carmax', 'CarMax', 'Other', 'carmax', 'wd1', 'External'),
];

// State job portals. Most have no open feed, so the app links to them.
const portals = `AL personnel.alabama.gov|AK dot.alaska.gov|AZ azstatejobs.azdoa.gov|AR arcareers.arkansas.gov|CA jobs.ca.gov|CO colorado.gov/jobs|CT jobapscloud.com|DE jobapscloud.com|FL peoplefirst.myflorida.com|GA careers.georgia.gov|HI jobs.hawaii.gov|ID governmentjobs.com|IL illinois.jobs2web.com|IN indianacareers.com|IA governmentjobs.com|KS jobs.ks.gov|KY personnel.ky.gov|LA jobs.la.gov|ME maine.gov/bhr/home|MD dbm.maryland.gov/jobseekers|MA mass.gov/masscareers|MI michigan.gov/mdcs|MN mn.gov/mmb/careers|MS mspb.ms.gov|MO mocareers.mo.gov|MT statecareers.mt.gov|NE statejobs.nebraska.gov|NV nvjobs.nv.gov|NH das.nh.gov/hr/jobs.aspx|NJ nj.gov/csc|NM spo.state.nm.us|NY statejobs.ny.gov|NC nc.wd108.myworkdayjobs.com/NC_Careers|ND nd.gov/omb/public/careers|OH careers.ohio.gov|OK okgov.wd1.myworkdayjobs.com|OR oregon.wd5.myworkdayjobs.com/SOR_External_Career_Site|PA employment.pa.gov|RI apply.ri.gov|SC jobs.sc.gov|SD bhr.sd.gov/jobseekers|TN tn.gov/hr/job-applicants.html|TX workintexas.com|UT statejobs.utah.gov|VT careers.vermont.gov|VA jobs.virginia.gov|WA careers.wa.gov|WV personnel.wv.gov|WI wisc.jobs`;
export const statePortals = Object.fromEntries(portals.split('|').map((x) => { const [s, u] = x.split(' '); return [s, `https://${u}`]; }));
