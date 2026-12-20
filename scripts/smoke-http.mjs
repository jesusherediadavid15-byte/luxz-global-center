import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';

const root = process.cwd();
const baseUrl = 'http://127.0.0.1:4173';
const server = spawn(
  process.execPath,
  [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--host', '127.0.0.1', '--port', '4173', '--strictPort'],
  { cwd: root, stdio: 'ignore' },
);

async function request(pathname, checkBody) {
  const response = await fetch(new URL(pathname, baseUrl));
  if (!response.ok) {
    throw new Error(`${pathname} returned HTTP ${response.status}`);
  }

  const body = await response.text();
  if (checkBody && !checkBody(body)) {
    throw new Error(`${pathname} did not contain the expected content`);
  }
}

try {
  let ready = false;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (server.exitCode !== null) {
      throw new Error(`Vite exited before becoming ready (${server.exitCode})`);
    }

    try {
      const response = await fetch(baseUrl);
      if (response.ok) {
        ready = true;
        break;
      }
    } catch {
      await delay(500);
    }
  }

  if (!ready) {
    throw new Error('Vite did not become ready within 20 seconds');
  }

  await request('/', (body) => body.includes('<title>LUXZ GLOBAL CENTER</title>'));
  await request('/styles.css', (body) => body.includes('.topbar'));
  await request('/catalog.ts', (body) => body.includes('renderGames'));
  await request('/account.ts', (body) => body.includes('createClient'));
  await request('/images/logos/free-fire.svg', (body) => body.includes('FREE'));
  await request('/favicon.svg', (body) => body.includes('<svg'));

  console.log('HTTP smoke checks passed for the page, styles, TypeScript entries, and static assets.');
} finally {
  server.kill();
}
