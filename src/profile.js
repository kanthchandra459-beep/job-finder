import { z } from 'zod';

const s = (max) => z.string().trim().max(max).default('');
const list = (max, n) => z.array(z.string().trim().max(max)).max(n).default([]).transform((a) => [...new Set(a.filter(Boolean))]);

export const Profile = z.object({
  name: s(120), headline: s(250), email: s(200), phone: s(60), location: s(120), links: list(300, 8), summary: s(4000),
  skills: list(200, 150),
  jobs: z.array(z.object({ title: s(200), company: s(200), location: s(150), start: s(40), end: s(40), bullets: list(1500, 40) })).max(30).default([]),
  projects: list(900, 30), awards: list(600, 40), certifications: list(300, 40), education: list(400, 20),
  yearsExperience: z.union([z.number().min(0).max(60), z.literal('')]).default(''), teamSize: z.union([z.number().int().min(0).max(100000), z.literal('')]).default(''),
  targetRoles: list(120, 10), locations: list(120, 10), remote: z.boolean().default(true),
  sponsorship: z.enum(['', 'yes', 'no']).default(''), citizen: z.enum(['', 'yes', 'no']).default(''),
  skipSources: list(80, 300),
});
export const emptyProfile = () => Profile.parse({});
