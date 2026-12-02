// The MCP integration tour (hub/tools/mcp-tour.mjs) against a fresh demo hub over HTTP.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runTour } from '../hub/tools/mcp-tour.mjs';

const serverScript = fileURLToPath(new URL('../hub/server.mjs', import.meta.url));
const port = 19788 + Math.floor(Math.random() * 1000);

test('mcp tour: one request goes around the loop and every forbidden move is refused', async (t) => {
  const child = spawn(process.execPath, [serverScript, 'demo', '--port', String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
  t.after(() => child.kill());
  await new Promise((resolve, reject) => {
    child.stderr.on('data', (d) => { if (/Demonstração/.test(String(d))) resolve(); });
    child.on('exit', (code) => reject(new Error(`demo exited ${code}`)));
  });
  const { intent, steps } = await runTour(`http://127.0.0.1:${port}`);
  assert.match(intent, /^I-\d+$/);
  for (const s of steps) assert.ok(s.pass, `${s.n}. ${s.title}: esperado ${s.expect}, veio ${s.got}: ${s.text}`);
  assert.ok(steps.filter((s) => s.expect === 'refused').length >= 8);
});
