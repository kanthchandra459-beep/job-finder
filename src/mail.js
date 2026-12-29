// Account emails, sent through Resend's web API because many hosts block mail ports.
// Links use APP_URL and never the address a visitor's browser claims, which can be faked.
export const mailReady = () => Boolean(process.env.RESEND_API_KEY && process.env.MAIL_FROM && process.env.APP_URL);

const TEXT = {
  confirm: ['Confirm your email for Job Finder', 'Open this link to confirm your email and start using Job Finder:', 'The link works for 24 hours. If you did not create an account, ignore this email.'],
  reset: ['Reset your Job Finder password', 'Open this link to choose a new password:', 'The link works for 1 hour. If you did not ask for it, ignore this email and your password stays the same.'],
};

export async function sendLink(kind, to, token) {
  const [subject, before, after] = TEXT[kind];
  const link = `${process.env.APP_URL.replace(/\/+$/, '')}/#/${kind}/${token}`; // the part after # is never sent to a server or kept in its logs
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST', signal: AbortSignal.timeout(20000),
    headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json', 'user-agent': 'job-finder' },
    body: JSON.stringify({ from: process.env.MAIL_FROM, to: [to], subject, text: `${before}\n\n${link}\n\n${after}\n` }),
  });
  if (!r.ok) throw new Error(`The email service answered with error ${r.status}.`);
}
