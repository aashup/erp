/** Builds the web app in ../fe into ./dist, or serves it for development: node scripts/web.mjs build|dev */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const fe = join(import.meta.dirname, '../../fe');
const dist = join(import.meta.dirname, '../dist');

if (!existsSync(join(fe, 'node_modules/vite'))) {
  console.error('The web app\'s libraries are missing. Run: npm --prefix ../fe ci --legacy-peer-deps');
  process.exit(1);
}

function run(script, ...args) {
  // The page always asks the app itself for /api, and the app passes it on to the chosen server
  const { status } = spawnSync(process.execPath, [join(fe, 'node_modules', script), ...args], {
    cwd: fe, stdio: 'inherit', env: { ...process.env, VITE_API_URL: '' },
  });
  if (status !== 0) process.exit(status ?? 1);
}

if (process.argv[2] === 'dev') {
  run('vite/bin/vite.js', '--strictPort');
} else {
  run('typescript/bin/tsc', '-b');
  run('vite/bin/vite.js', 'build', '--outDir', dist, '--emptyOutDir');
  // The browser version's service worker; the app's files are inside the program
  for (const name of readdirSync(dist)) if (/^(sw|registerSW|workbox-.*)\.js$|\.webmanifest$/.test(name)) rmSync(join(dist, name));
}
