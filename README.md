# Job Finder

Finds jobs for anyone, compares each posting with their resume, makes resume versions for the job, and asks before every application.

## Start it

**Windows:** on GitHub choose Code, then Download ZIP, and extract it. Install Node.js (LTS) from https://nodejs.org, then double-click `start-windows.bat` in the extracted folder.

**Mac or Linux:** `npm ci && npm start`, then open http://localhost:4310.

Accounts, resumes and applications are stored in the `data` folder on the computer that runs the app. One account can hold several people.

## How it works

1. **Profile.** Add a PDF, Word or text resume, or a LinkedIn profile saved as PDF. Check what was read.
2. **Search.** The app reads employers' own job boards: state and federal government, healthcare, product companies, insurers and any employer you add by its careers page. Every search says which places could not be read.
3. **Score.** Each requirement is marked Yes, Partly, Not shown or Check, with the resume line that proves it. *Fit* is the share of requirements shown. *Outlook* is a rough guide, not a probability.
4. **Resume.** Three versions per job, a list of what changed, and a PDF that applicant tracking systems can read.
5. **Apply.** You approve one version for one job. Only then does the app link to the employer's form and let you mark it as sent. If the resume or contact details change, the approval lapses. The app never submits an application.

The **dashboard** is the first page: next steps, good matches, applications by stage, and the skills employers ask for most that the profile lacks.

## Optional settings

Copy `.env.example` to `.env`.

- `ANTHROPIC_API_KEY`: Claude reads resumes and rewords lines. Resume and posting text is then sent to Anthropic, and use is billed to the key's owner. The default model, Claude Opus 5.6, needs 30-day data retention. A rewrite that adds a number, skill or name the profile does not have is refused.
- `USAJOBS_API_KEY` and `USAJOBS_EMAIL`: federal jobs. The key is free at https://developer.usajobs.gov.

## Forgotten password

On the computer that runs the app, open a terminal in its folder and run `npm run reset-password -- you@example.com`. It prints a new password.

## Updating

Close the app, replace everything except the `data` folder and `.env`, delete `node_modules`, and start it again.

## Security

Passwords are hashed with scrypt, sessions are HttpOnly cookies, accounts can't see each other, and careers pages can't point the app at a private network. Resume files are read in a separate thread with time and memory limits. The database in `data` is not encrypted, so protect the computer it is on.

## Hosting it for other people

The `Dockerfile` runs it on any container host. Serve it over HTTPS, keep `/app/data` on a disk that lasts, and set `SIGNUP_CODE` if only invited people should join. Before opening it to the public, add password reset by email, backups and a privacy notice: it holds people's resumes.

## Limits

- LinkedIn, Indeed and governmentjobs.com have no open feed the app can use. The app links to a filled-in search there, and "Add a job" brings a posting back.
- Workday's job feed is the one its careers pages use, not a documented API, so it can change. Many Workday sites (CVS, Humana, McKesson, State of Oregon and others) check that a visitor is a person. The app doesn't try to get around that: it links to them with the search filled in.
- Skill matching uses a built-in list (`src/skills.js`), strongest for IT, healthcare, finance, office and trade work. Requirements it can't judge are marked Check.

## Development

`npm test` runs the tests without the network. `npm run check-sources` asks every built-in employer for jobs.
