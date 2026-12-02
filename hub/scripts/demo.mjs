#!/usr/bin/env node
// The hub with the demo week (kit/hub/demo/seed), embedded Postgres and the development login.
//   node scripts/demo.mjs [--fresh] [--port 3100]     development server (nuxt dev)
//   node scripts/demo.mjs --built [--port 3100]       the built server (.output), after pnpm build
//   node scripts/demo.mjs --empty [--built]           a hub as just installed: no data, no development
//                                                     login; the first visit creates the administrator
// The hub's clock starts on the workday after the demo week, so the week reads as recent.
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { fresh: { type: 'boolean' }, built: { type: 'boolean' }, empty: { type: 'boolean' }, port: { type: 'string', default: '3100' } } });
const root = fileURLToPath(new URL('..', import.meta.url));
const dataDir = fileURLToPath(new URL(values.empty ? '../.data/empty' : '../.data/demo', import.meta.url));
if (values.fresh) rmSync(dataDir, { recursive: true, force: true });

const demo = {
  AIGILE_SEED: process.env.AIGILE_SEED ?? '../kit/hub/demo/seed',
  AIGILE_NOW: process.env.AIGILE_NOW ?? '2026-12-08T09:00:00Z',
  AIGILE_DEV_LOGIN: '1',
  AIGILE_CONFIG: process.env.AIGILE_CONFIG ?? 'hub.demo.json',
  GITHUB_WEBHOOK_SECRET: process.env.GITHUB_WEBHOOK_SECRET ?? 'demo-webhook-secret',
};
const env = {
  ...process.env,
  AIGILE_PGLITE_DIR: process.env.AIGILE_PGLITE_DIR ?? dataDir,
  ...(values.empty ? { AIGILE_CONFIG: 'nenhum.json', DATABASE_URL: '' } : demo),
  PORT: values.port,
  HOST: '127.0.0.1',
  NITRO_HOST: '127.0.0.1',
  NITRO_PORT: values.port,
};
const args = values.built ? ['.output/server/index.mjs'] : ['node_modules/nuxt/bin/nuxt.mjs', 'dev', '--port', values.port, '--host', '127.0.0.1'];
const child = spawn(process.execPath, args, { cwd: root, env, stdio: 'inherit' });
child.on('exit', (code) => process.exit(code ?? 0));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
