# Job Finder

Finds jobs for anyone, compares each posting with their resume, makes resume versions for the job, and asks before every application.

## Start it

**Windows:** on GitHub choose Code, then Download ZIP, and extract it. Install Node.js (LTS) from https://nodejs.org, then double-click `start-windows.bat` in the extracted folder.

**Mac or Linux:** `npm ci && npm start`, then open http://localhost:4310.

Accounts, resumes and applications are stored in the `data` folder on the computer that runs the app. One account can hold several people.

## How it works

1. **Profile.** Add a PDF, Word or text resume, or a LinkedIn profile saved as PDF. It fills in the profile at once, and a new profile is saved for you. Check what was read.
2. **Search.** The app reads employers' own job boards: state and federal government, healthcare, product companies, insurers and any employer you add by its careers page. Every search says which places could not be read.
3. **Score.** Each requirement is marked Yes, Partly, Not shown or Check, by keywords or by AI, with the resume line that proves it. *Fit* is the share of requirements shown. *Outlook* is a rough guide, not a probability.
4. **Resume.** Three versions per job, a list of what changed, and a PDF that applicant tracking systems can read.
5. **Apply.** You approve one version for one job. Only then does the app link to the employer's form and let you mark it as sent. If the resume or contact details change, the approval lapses. The app never submits an application.

The **dashboard** is the first page: next steps, good matches, applications by stage, and the skills employers ask for most that the profile lacks.

## Optional settings

Copy `.env.example` to `.env`.

- `ANTHROPIC_API_KEY`: one key shared by every account, with a daily limit (`AI_DAILY_LIMIT`). For your own use, add the key on the app's AI page instead.
- `USAJOBS_API_KEY` and `USAJOBS_EMAIL`: federal jobs. The key is free at https://developer.usajobs.gov.

## AI matching

Add a Claude API key on the **AI** page. Each account pays for its own use, up to a monthly limit you set. The limit uses estimated costs, so set one in the Claude Console too.

Claude lists the requirements in a posting and judges each by meaning. The app then checks the answer: a requirement must be a word-for-word quote from the posting, a match must point to a real profile line, and too few years of experience can't count as a full match. The score is calculated by the app, not by the AI. If the profile or posting changes, the old answer is dropped and the job goes back to keyword matching until it is checked again.

Claude also reads resumes and rewords lines. A rewrite that adds a number, skill or name the profile does not have is refused.

Profile and posting text is sent to Anthropic. The default model, Claude Opus 5.6, needs 30-day data retention. The key is encrypted with `data/secret.key` (or `SECRET_KEY`), is never shown again and is left out of the data download. Anyone with the whole `data` folder can unlock it.

## Forgotten password

If email is set up, use **Forgot password?** on the sign-in page. Otherwise:

On the computer that runs the app, open a terminal in its folder and run `npm run reset-password -- you@example.com`. It prints a new password.

## Backups

The app saves a copy of its database once a day while it runs, in `data/backups`, and keeps the last seven. To go back to one, close the app and run `npm run restore-backup -- 2026-12-29` with the day you want. The replaced database is kept in `data`. These copies are on the same disk, so copy the `data` folder somewhere else now and then too.

Problems are written to `data/errors.log`.

## Updating

Close the app, replace everything except the `data` folder and `.env`, delete `node_modules`, and start it again.

## Security

Passwords are hashed with scrypt, sessions are HttpOnly cookies, accounts can't see each other, and careers pages can't point the app at a private network. Resume files are read in a separate thread with time and memory limits. Apart from AI keys, the database in `data` is not encrypted, so protect the computer it is on.

## Hosting it for other people

The `Dockerfile` runs it on any container host. Serve it over HTTPS, keep `/app/data` on a disk that lasts, set `SECRET_KEY`, use `/healthz` as the health check, and set `SIGNUP_CODE` if only invited people should join. 

For accounts other people can rely on, also set `APP_URL`, `CONTACT_EMAIL`, `RESEND_API_KEY` and `MAIL_FROM` (see `.env.example`). New accounts then confirm their email before they can use the app, and a forgotten password is reset by email. Sending to other people needs a domain verified with [Resend](https://resend.com).

- **Memory:** use a server with at least 1 GB. One search peaks near 600 MB and three at once near 700 MB. On 1 GB, set `PLACES_AT_ONCE=3` and `SEARCHES_AT_ONCE=2`. Public job lists are shared between accounts for an hour.
- **One copy only:** the database is a file, so run a single instance.
- **Backups:** turn on the host's own daily disk snapshots as well. The daily copies in `data/backups` are inside them and are safe to restore. Keep `SECRET_KEY` somewhere else too.
- **Railway:** add a volume at `/app/data` and set `RAILWAY_RUN_UID=0`, because its volumes belong to root.
- **Privacy notice and terms:** plain-language pages are at `#/privacy` and `#/terms`. They describe what the app does, but they are not legal advice. Have them checked before you open it to the public.

## Limits

- LinkedIn, Indeed and governmentjobs.com have no open feed the app can use. The app links to a filled-in search there, and "Add a job" brings a posting back.
- Workday's job feed is the one its careers pages use, not a documented API, so it can change. Many Workday sites (CVS, Humana, McKesson, State of Oregon and others) check that a visitor is a person. The app doesn't try to get around that: it links to them with the search filled in.
- Without AI, skill matching uses a built-in list (`src/skills.js`), strongest for IT, healthcare, finance, office and trade work. Requirements it can't judge are marked Check.

## Development

`npm test` runs the tests without the network. `npm run check-sources` asks every built-in employer for jobs.
