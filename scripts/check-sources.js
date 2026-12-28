// Asks every built-in employer for jobs and says which ones answer.
import { directory } from '../src/sources/directory.js';
import { boards } from '../src/sources/boards.js';
import { pool } from '../src/net.js';

const terms = process.argv.slice(2).length ? process.argv.slice(2) : ['engineer'];
let failed = 0;
await pool(directory.filter((s) => !s.browserOnly), 5, async (s) => {
  try {
    const jobs = await boards[s.kind].list(s, { terms, locations: [], remote: true });
    let d = jobs[0]; if (d && !d.description && boards[s.kind].detail) d = { ...d, ...(await boards[s.kind].detail(s, d)) };
    console.log(`${jobs.length && d.description ? 'ok   ' : 'EMPTY'} ${s.name}: ${jobs.length} jobs${d ? `, first: ${d.title} (${d.location})` : ''}`);
  } catch (e) { failed++; console.log(`FAIL  ${s.name}: ${e.cause?.code || e.message}`); }
});
process.exitCode = failed ? 1 : 0;
