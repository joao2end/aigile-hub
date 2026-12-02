import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLedger, parseLog } from '../hub/tools/ai-ledger.mjs';
import { addWorkdays, dailyThroughput, forecast, monteCarlo, readIntents, render, weekMetrics, weekOf, whenReady, workdaysBetween } from '../hub/tools/flow-metrics.mjs';

const ledgerScript = fileURLToPath(new URL('../hub/tools/ai-ledger.mjs', import.meta.url));

test('ledger: keeps AI commits and flags what breaks the accountability rule', () => {
  const F = '\x1f';
  const R = '\x1e';
  const log = [
    ['a1', '2026-11-23', 'Bianca', 'feat: cancel order', 'AI-Assisted: pair\nAccountable: Bianca Souza <b@x.com>\nApproved-by: Rafael Lima'],
    ['a2', '2026-11-24', 'Thiago', 'fix: typo', ''],
    ['a3', '2026-11-24', 'Thiago', 'feat: report', 'AI-Assisted: pair'],
    ['a4', '2026-11-25', 'Bianca', 'test: refund', 'AI-Assisted: tests\nAccountable: Bianca Souza\nReviewed-by: bianca souza <b@x.com>'],
  ].map((c) => c.join(F)).join(R + '\n') + R;
  const entries = buildLedger(parseLog(log));
  assert.deepEqual(entries.map((e) => e.hash), ['a1', 'a3', 'a4']);
  assert.deepEqual(entries[0].problems, []);
  assert.deepEqual(entries[1].problems, ['sem responsável', 'sem aprovação humana']);
  assert.deepEqual(entries[2].problems, ['responsável aprovou o próprio trabalho']);
});

test('ledger: runs on a real repository and --check fails on a pending entry', () => {
  const repo = mkdtempSync(join(tmpdir(), 'aigile-ledger-'));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: repo, encoding: 'utf8' });
  git('init', '-q');
  const commit = (file, message) => {
    writeFileSync(join(repo, file), file);
    git('add', file);
    git('commit', '-q', '-m', message);
  };
  commit('a.txt', 'feat: a\n\nAI-Assisted: pair\nAccountable: Ana\nApproved-by: Rui');
  let run = spawnSync(process.execPath, [ledgerScript, '--check'], { cwd: repo, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /\| feat: a \| pair \| Ana \| Rui \| - \|/);

  commit('b.txt', 'feat: b\n\nAI-Assisted: pair\nAccountable: Ana');
  run = spawnSync(process.execPath, [ledgerScript, '--check'], { cwd: repo, encoding: 'utf8' });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /sem aprovação humana/);
});

test('flow: weeks and times in workdays', () => {
  assert.equal(weekOf('2026-11-25'), '2026-11-23'); // Wednesday -> Monday
  assert.equal(weekOf('2026-11-29'), '2026-11-23'); // Sunday belongs to the week before
  assert.equal(workdaysBetween('2026-11-23', '2026-11-23'), 0);
  assert.equal(workdaysBetween('2026-11-23', '2026-11-27'), 4);
  assert.equal(workdaysBetween('2026-11-27', '2026-11-30'), 1); // Friday -> Monday
});

test('flow: reads intent files, metrics per week, forecast and the finish-first warning', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aigile-flow-'));
  mkdirSync(join(dir, 'intents'));
  const intent = (id, fields) => writeFileSync(join(dir, 'intents', `${id}.md`),
    `---\nid: ${id}\ntitle: "Item ${id}"\n${Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n\n## Problema\n`);
  intent('I-001', { status: 'accepted', created: '2026-11-16', started: '2026-11-16', accepted: '2026-11-18', reopened: 0 });
  intent('I-002', { status: 'accepted', created: '2026-11-16', started: '2026-11-17', accepted: '2026-11-20', reopened: 1 });
  intent('I-003', { status: 'accepted', created: '2026-11-17', started: '2026-11-23', accepted: '2026-11-25', reopened: 0 });
  intent('I-004', { status: 'verifying', created: '2026-11-24', started: '2026-11-25', accepted: '', reopened: 0 });
  intent('I-005', { status: 'ready', created: '2026-11-24', started: '', accepted: '', reopened: 0 });
  intent('_template', { status: 'draft', created: '2026-01-01' });

  const items = readIntents(dir);
  assert.equal(items.length, 5); // the template is not an item
  assert.equal(items[0].title, 'Item I-001');
  const rows = weekMetrics(items);
  assert.deepEqual(rows.map((r) => [r.week, r.accepted]), [['2026-11-16', 2], ['2026-11-23', 1]]);
  assert.equal(rows[0].loopTime, 2.5);
  assert.equal(rows[0].leadTime, 3);
  assert.equal(rows[0].rework, 0.5);
  assert.deepEqual(forecast(rows, 4), { min: 1, max: 2, weeks: 2, counts: [{ week: '2026-11-16', accepted: 2 }, { week: '2026-11-23', accepted: 1 }] });
  const text = render(rows, items, 4);
  assert.match(text, /Esperando verificação ou aceite: 1 \(I-004\)\./);
  assert.match(text, /Terminar antes de começar/);
  assert.match(text, /Prontas para puxar: 1\./);
});

test('flow: weeks without acceptance count as zero in the forecast', () => {
  const rows = [{ week: '2026-11-02', accepted: 3 }, { week: '2026-11-16', accepted: 2 }];
  // the gap week (11-09) is a zero; with today, only complete weeks count (up to 11-23)
  assert.deepEqual(forecast(rows, 4).counts.map((c) => c.accepted), [3, 0, 2]);
  const f = forecast(rows, 4, '2026-12-01');
  assert.deepEqual(f.counts.map((c) => [c.week, c.accepted]), [['2026-11-02', 3], ['2026-11-09', 0], ['2026-11-16', 2], ['2026-11-23', 0]]);
  assert.equal(f.min, 0);
  // everything accepted this week: that week alone
  assert.deepEqual(forecast([{ week: '2026-11-30', accepted: 2 }], 4, '2026-12-02').counts, [{ week: '2026-11-30', accepted: 2 }]);
});

test('flow: when ready, by Monte Carlo on daily throughput', () => {
  assert.equal(addWorkdays('2026-11-27', 1), '2026-11-30'); // Friday + 1 workday = Monday
  const items = [
    { id: 'A', status: 'accepted', started: '2026-11-23', accepted: '2026-11-24' },
    { id: 'B', status: 'accepted', started: '2026-11-23', accepted: '2026-11-26' },
    { id: 'C', status: 'building', started: '2026-11-25' },
    { id: 'D', status: 'verifying', started: '2026-11-24', approved_by: 'Rafael' },
    { id: 'E', status: 'ready' },
    { id: 'F', status: 'ready' },
    { id: 'G', status: 'dropped' },
  ];
  const days = dailyThroughput(items, '2026-11-27');
  // from the first start (Mon 23) to today (Fri 27): 5 workdays, 2 with one acceptance
  assert.deepEqual(days.map((d) => d.accepted), [0, 1, 0, 1, 0]);

  // constant throughput of one a day: item k is done on workday k, at every percentile
  assert.deepEqual(monteCarlo([1], 3, { trials: 200 }), [1, 2, 3].map((n) => ({ p50: n, p85: n, p95: n })));
  assert.equal(monteCarlo([0, 0], 2), null);
  const sim = monteCarlo([0, 1], 5, { trials: 2000 });
  for (const s of sim) assert.ok(s.p50 <= s.p85 && s.p85 <= s.p95);
  assert.ok(sim[0].p50 < sim[4].p50);
  assert.deepEqual(monteCarlo([0, 1], 5, { trials: 2000 }), sim); // seeded: same data, same answer

  const r = whenReady(items, ['F', 'E', 'C'], '2026-11-27', { trials: 2000 });
  assert.deepEqual(r.items.map((i) => [i.id, i.position]), [['D', 1], ['C', 2], ['F', 3], ['E', 4]]);
  assert.deepEqual({ ...r.basis }, { from: '2026-11-23', to: '2026-11-27', days: 5, accepted: 2, zeroDays: 3, mean: 0.4, trials: 2000 });
  assert.ok(r.items[0].p85.date > '2026-11-27');
  assert.deepEqual(whenReady([{ id: 'X', status: 'ready' }], ['X'], '2026-11-27').items, []);
});
