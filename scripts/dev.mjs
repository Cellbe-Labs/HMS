// Development launcher: starts the API (backend/) and the web app (frontend/) together.
// Run from the repo root with `npm run dev`. It refuses to run in production.
import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

if (process.env.NODE_ENV === 'production') {
  console.error('scripts/dev.mjs is for development only and will not run with NODE_ENV=production.');
  process.exit(1);
}

const root = fileURLToPath(new URL('..', import.meta.url));
const apps = [
  { name: 'api', dir: 'backend', color: '\x1b[36m' },
  { name: 'web', dir: 'frontend', color: '\x1b[35m' },
];

for (const app of apps) {
  if (!existsSync(`${root}${app.dir}/node_modules`)) {
    console.error(`${app.dir}/node_modules is missing. Run "npm ci" in ${app.dir}/ first.`);
    process.exit(1);
  }
}
if (!existsSync(`${root}backend/.env`)) {
  console.error('backend/.env is missing. Create it (the variables are checked in backend/src/config/env.ts; see backend/README.md).');
  process.exit(1);
}

// Start the web app from a clean build cache: a stale frontend/.next can serve old pages or fail
// after branch switches and dependency changes.
const nextCache = `${root}frontend/.next`;
if (existsSync(nextCache)) {
  try {
    rmSync(nextCache, { recursive: true, force: true });
    console.log('Removed frontend/.next for a clean start.');
  } catch (error) {
    // Usually a running `next dev` still holds the folder open.
    console.error(`Could not remove frontend/.next (${error.code ?? error.message}). Stop any running web app and try again.`);
    process.exit(1);
  }
}

const children = apps.map((app) => {
  const child = spawn('npm run dev', { cwd: `${root}${app.dir}`, shell: true, env: { ...process.env, NODE_ENV: 'development' } });
  const tag = `${app.color}[${app.name}]\x1b[0m `;
  const pipe = (stream, out) =>
    stream.on('data', (chunk) => {
      for (const line of String(chunk).split(/\r?\n/)) if (line) out.write(`${tag}${line}\n`);
    });
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on('exit', (code) => {
    console.error(`${tag}stopped (exit ${code ?? 'signal'}). Stopping the other app.`);
    stop(code ?? 1);
  });
  return child;
});

let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const c of children) {
    if (c.exitCode === null) {
      if (process.platform === 'win32') spawn('taskkill', ['/pid', String(c.pid), '/t', '/f']);
      else c.kill('SIGTERM');
    }
  }
  setTimeout(() => process.exit(code), 500);
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
