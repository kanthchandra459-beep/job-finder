import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');
const { openDb } = await import('./db.js');
const { createApp } = await import('./app.js');

const port = Number(process.env.PORT || 4310), host = process.env.HOST || '127.0.0.1';
const server = createApp(openDb()).listen(port, host, () => console.log(`Job Finder is running. Open http://localhost:${port} in your browser.`));
server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is in use. Job Finder may already be running at http://localhost:${port}` : e.message); process.exit(1); });
