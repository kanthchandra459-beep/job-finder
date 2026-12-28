import test from 'node:test';
import assert from 'node:assert/strict';
import { textToProfile, fileToText } from '../src/resume.js';
import { scoreJob } from '../src/match.js';
import { readPostings } from '../src/sources/page.js';
import { detectBoard } from '../src/sources/boards.js';
import { htmlToText } from '../src/text.js';
import { RESUME } from './fixtures.js';

const quick = (name, fn) => { const t = performance.now(); fn(); assert.ok(performance.now() - t < 1500, `${name} took too long`); };

test('hostile text can not freeze the app', () => {
  const p = textToProfile(RESUME); const score = (description) => scoreJob({ title: 't', description }, p);
  quick('email', () => textToProfile('a.'.repeat(47000) + '@')); quick('letters', () => textToProfile('a'.repeat(95000)));
  quick('scripts', () => readPostings('<script '.repeat(150000), 'https://a.example')); quick('scripts 2', () => readPostings('<script>'.repeat(150000), 'https://a.example')); quick('board', () => detectBoard('greenhouse.io/embed/job_board?'.repeat(50000)));
  quick('tags', () => htmlToText('<'.repeat(300000))); quick('open scripts', () => htmlToText('<script'.repeat(100000))); quick('words', () => score('must be only require lead '.repeat(1500)));
});

test('messy resumes still give a draft', () => {
  assert.equal(textToProfile('Experience\nEngineer 2010 - 2012\n'.repeat(500)).jobs.length, 30); textToProfile('Experience\nJan 2010 - 2012\n' + 'Engineer at Company Inc\n'.repeat(4000));
});

test('damaged and oversized files are refused', async () => {
  await assert.rejects(fileToText(Buffer.from('%PDF-1.4 broken'))); await assert.rejects(fileToText(Buffer.from('PK broken')));
  const bomb = Buffer.alloc(80); bomb.write('PK\x01\x02', 10, 'latin1'); bomb.write('PK'); bomb.writeUInt32LE(4e9, 34); await assert.rejects(fileToText(bomb), /too large/);
});
