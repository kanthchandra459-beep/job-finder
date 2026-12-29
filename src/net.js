// Outbound requests. Job board APIs have fixed hosts; careers pages are addresses that a
// user typed, so those must never reach this machine or its private network.
import { createHash, randomUUID } from 'node:crypto';
import { lookup as dnsLookup } from 'node:dns';
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { readFile, rename, writeFile } from 'node:fs/promises';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';

const blocked = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]]) {
  blocked.addSubnet(net, bits, 'ipv4');
}
// Only global unicast IPv6 (2000::/3) is public; 2002::/16 and 64:ff9b::/96 can wrap private IPv4 addresses.
const publicV6 = new BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');
const wrappedV6 = new BlockList();
wrappedV6.addSubnet('2002::', 16, 'ipv6');
wrappedV6.addSubnet('2001::', 32, 'ipv6');

export function isPublicAddress(ip) {
  const v = isIP(ip);
  if (v === 4) return !blocked.check(ip, 'ipv4');
  return v === 6 && publicV6.check(ip, 'ipv6') && !wrappedV6.check(ip, 'ipv6');
}

// The connection uses the very address that was checked, so DNS can't change in between.
function publicLookup(host, options, done) {
  dnsLookup(host, { ...options, all: true }, (err, list) => {
    if (err) return done(err);
    if (!list.length || !list.every((a) => isPublicAddress(a.address))) return done(new Error('That address is not on the public internet.'));
    if (options.all) return done(null, list);
    done(null, list[0].address, list[0].family);
  });
}

const HEADERS = { 'user-agent': 'Mozilla/5.0 (compatible; JobFinder/0.1)', 'accept-language': 'en-US,en;q=0.9' };
const MAX_BYTES = 6_000_000;

export async function fetchPage(address, hops = 4) {
  const url = new URL(address);
  if (url.protocol !== 'https:') throw new Error('Use a web address that starts with https://');
  if (url.port && url.port !== '443') throw new Error('That web address uses a port that is not allowed.');
  const bare = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(bare) && !isPublicAddress(bare)) throw new Error('That address is not on the public internet.');
  const res = await new Promise((resolve, reject) => {
    const req = https.get(url, { lookup: publicLookup, headers: { ...HEADERS, accept: 'text/html,application/xhtml+xml' }, signal: AbortSignal.timeout(20000) }, (r) => {
      const chunks = []; let size = 0;
      r.on('data', (c) => { size += c.length; if (size > MAX_BYTES) req.destroy(new Error('That page is too large to read.')); else chunks.push(c); });
      r.on('end', () => resolve({ status: r.statusCode, location: r.headers.location, check: r.headers['cf-mitigated'], body: Buffer.concat(chunks).toString('utf8') }));
      r.on('error', reject);
    });
    req.on('error', reject);
  });
  personOnly(res.check);
  if (res.status >= 300 && res.status < 400 && res.location) {
    if (!hops) throw new Error('That page redirects too many times.');
    return fetchPage(new URL(res.location, url).href, hops - 1);
  }
  if (res.status >= 400) throw new Error(`The site answered with error ${res.status}.`);
  return { url: url.href, html: res.body };
}

// Workday sites on the same server group (wd1, wd5 and so on) share one limit, so each group
// gets one request at a time with a pause between them.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const turns = new Map();
const waitTurn = (group, ms) => { const t = (turns.get(group) || Promise.resolve()).then(() => sleep(ms)); turns.set(group, t); return t; };

export async function fetchJson(url, opts = {}) {
  const shared = new URL(url).hostname.match(/\.(wd\d+)\.myworkdayjobs\.com$/)?.[1];
  if (shared) await waitTurn(shared, Number(process.env.WORKDAY_GAP_MS || 700));
  let res = await send(url, opts);
  personOnly(res.headers.get('cf-mitigated'));
  if (res.status === 429) { // asked to slow down: wait as told, then try once more
    const ms = Math.min(30, Number(res.headers.get('retry-after')) || 8) * 1000;
    await (shared ? waitTurn(shared, ms) : sleep(ms));
    res = await send(url, opts);
  }
  if (!res.ok) throw new Error({ 404: 'Not found on this job board.', 429: 'The job board is busy. Try again in a few minutes.' }[res.status] || `The job board answered with error ${res.status}.`);
  return res.json();
}

// Some sites check that a visitor is a person. The app respects that and doesn't try to get around it.
const personOnly = (mark) => { if (mark === 'challenge') throw new Error('This site only lets people in, not apps. Open it yourself and use "Add a job".'); };

function send(url, { method = 'GET', body, headers = {} }) {
  return fetch(url, {
    method,
    headers: { ...HEADERS, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body && JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(60000),
  });
}

// Whole job lists are public and the same for everyone, so all accounts share a copy for an hour.
let shelf = null;
export function keepFeeds(dir) { shelf = dir; mkdirSync(dir, { recursive: true }); }
export function dropOldFeeds() { if (shelf) for (const f of readdirSync(shelf)) if (Date.now() - statSync(join(shelf, f)).mtimeMs > FEED_AGE) rmSync(join(shelf, f), { force: true }); }
const FEED_AGE = 3600_000; const pack = promisify(gzip), unpack = promisify(gunzip);
export async function fetchFeed(url) {
  if (!shelf) return fetchJson(url);
  const file = join(shelf, `${createHash('sha256').update(url).digest('hex').slice(0, 32)}.gz`);
  try { if (Date.now() - statSync(file).mtimeMs < FEED_AGE) return JSON.parse(await unpack(await readFile(file))); } catch { /* not kept yet, or damaged: read it again */ }
  const data = await fetchJson(url);
  try { const part = `${file}.${randomUUID()}`; await writeFile(part, await pack(JSON.stringify(data), { level: 1 })); await rename(part, file); } catch (e) { console.error('Job list not kept:', e.message); }
  return data;
}

export async function pool(items, size, fn) {
  const out = new Array(items.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}
