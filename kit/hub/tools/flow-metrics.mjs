#!/usr/bin/env node
// Flow panel (Painel de fluxo) from the intent files, with no story points and no manual sheet.
//   node tools/flow-metrics.mjs [--dir data] [--weeks 4] [--out flow-metrics.md]
// Reads the front matter of <dir>/intents/*.md:
//   id, title, status (draft|ready|building|verifying|accepted|dropped), created, started,
//   accepted, reopened. Dates are YYYY-MM-DD; times are in workdays; rows are calendar weeks.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

/** Reads the `key: value` lines between the first two `---` lines of a Markdown file. */
export function parseFrontMatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return null;
  const out = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_]+):\s*(.*)$/.exec(line);
    if (kv) out[kv[1]] = kv[2].trim().replace(/^["']|["']$/g, '');
  }
  return out;
}

const day = (s) => new Date(`${s}T00:00:00Z`);
const iso = (d) => d.toISOString().slice(0, 10);

/** Monday of the week of a date, as YYYY-MM-DD. */
export function weekOf(date) {
  const d = day(date);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return iso(d);
}

/** Workdays from a to b: 0 on the same day, 1 from Monday to Tuesday, 1 from Friday to Monday. */
export function workdaysBetween(a, b) {
  let n = 0;
  for (const d = day(a); d < day(b); d.setUTCDate(d.getUTCDate() + 1)) {
    const next = (d.getUTCDay() + 1) % 7;
    if (next !== 0 && next !== 6) n++;
  }
  return n;
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** One row per week that has an accepted item, oldest first. */
export function weekMetrics(items) {
  const weeks = new Map();
  for (const it of items) {
    if (!it.accepted) continue;
    const id = weekOf(it.accepted);
    (weeks.get(id) ?? weeks.set(id, []).get(id)).push(it);
  }
  return [...weeks].sort((a, b) => a[0].localeCompare(b[0])).map(([week, accepted]) => ({
    week,
    accepted: accepted.length,
    loopTime: mean(accepted.filter((i) => i.started).map((i) => workdaysBetween(i.started, i.accepted))),
    leadTime: mean(accepted.filter((i) => i.created).map((i) => workdaysBetween(i.created, i.accepted))),
    rework: accepted.filter((i) => Number(i.reopened) > 0).length / accepted.length,
  }));
}

const nextWeek = (w) => { const d = day(w); d.setUTCDate(d.getUTCDate() + 7); return iso(d); };

/**
 * Forecast as a range: fewest and most items accepted in the last n weeks. Weeks with nothing
 * accepted count as 0 (weekMetrics leaves them out, which made the range look better than it was).
 * With today, the range uses complete weeks only (up to last week), so a Monday does not drag the
 * minimum to 0; when every acceptance is in the current week, that week is used alone.
 * `counts` lists the weeks used, so the interface can show how the range came out.
 */
export function forecast(rows, n, today) {
  if (!rows.length) return null;
  const byWeek = new Map(rows.map((r) => [r.week, r.accepted]));
  let last = rows.at(-1).week;
  if (today) {
    const current = weekOf(today);
    const lastComplete = iso(new Date(day(current).getTime() - 7 * 864e5));
    last = lastComplete >= rows[0].week ? lastComplete : current;
  }
  const weeks = [];
  for (let w = rows[0].week; w <= last; w = nextWeek(w)) weeks.push({ week: w, accepted: byWeek.get(w) ?? 0 });
  const counts = weeks.slice(-n);
  const values = counts.map((c) => c.accepted);
  return { min: Math.min(...values), max: Math.max(...values), weeks: counts.length, counts };
}

/** The date n workdays after a date (n = 1 is the next workday). */
export function addWorkdays(date, n) {
  const d = day(date);
  for (let k = 0; k < n;) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) k++;
  }
  return iso(d);
}

/**
 * Items accepted per workday, zeros included, over the last `window` workdays up to today. The
 * window starts no earlier than the first day the team started an item, so the days before the
 * team existed do not count as days without delivery.
 */
export function dailyThroughput(items, today, window = 30) {
  const begun = items.map((i) => i.started || i.accepted).filter(Boolean).sort()[0];
  if (!begun) return null;
  const perDay = new Map();
  for (const i of items) if (i.accepted) perDay.set(i.accepted, (perDay.get(i.accepted) ?? 0) + 1);
  const days = [];
  for (const d = day(today); days.length < window && iso(d) >= begun; d.setUTCDate(d.getUTCDate() - 1)) {
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) days.unshift({ date: iso(d), accepted: perDay.get(iso(d)) ?? 0 });
  }
  return days.length ? days : null;
}

/** A small seeded generator (mulberry32): the same data gives the same forecast on every refresh. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PERCENTILES = [50, 85, 95];

/**
 * Monte Carlo on daily throughput: each trial draws past days at random (with replacement) until
 * `count` items are done, and records the workday on which the k-th item finished. The result has,
 * for each k, the workdays by which 50%, 85% and 95% of the trials had finished k items (null when
 * that took more than maxDays). Returns null when no item was accepted in the samples.
 */
export function monteCarlo(samples, count, { trials = 10000, seed = 1, maxDays = 260 } = {}) {
  if (!count || !samples.some((s) => s > 0)) return null;
  const random = rng(seed);
  const finish = Array.from({ length: count }, () => new Float64Array(trials));
  for (let t = 0; t < trials; t++) {
    let done = 0;
    let d = 0;
    while (done < count && d < maxDays) {
      d++;
      const got = samples[Math.floor(random() * samples.length)];
      for (let k = done; k < Math.min(count, done + got); k++) finish[k][t] = d;
      done += got;
    }
    for (let k = done; k < count; k++) finish[k][t] = Infinity;
  }
  return finish.map((f) => {
    f.sort();
    return Object.fromEntries(PERCENTILES.map((p) => {
      const v = f[Math.min(trials - 1, Math.ceil((p / 100) * trials) - 1)];
      return [`p${p}`, Number.isFinite(v) ? v : null];
    }));
  });
}

/**
 * When each item still to be done should be accepted. Order: what is waiting for verification or
 * acceptance, then what is in construction, then the ordered queue; the k-th item is ready when k
 * items have been accepted. Dates are workdays after today.
 */
export function whenReady(items, queueOrder, today, { window = 30, trials = 10000 } = {}) {
  const days = dailyThroughput(items, today, window);
  const open = items.filter((i) => !['accepted', 'dropped'].includes(i.status));
  const byId = new Map(open.map((i) => [i.id, i]));
  const order = [
    ...open.filter((i) => i.status === 'verifying').sort((a, b) => Number(!!b.approved_by) - Number(!!a.approved_by)),
    ...open.filter((i) => i.status === 'building'),
  ];
  for (const id of queueOrder) if (byId.has(id) && !order.includes(byId.get(id))) order.push(byId.get(id));
  const samples = days?.map((d) => d.accepted) ?? [];
  const accepted = samples.reduce((a, b) => a + b, 0);
  const basis = days && { from: days[0].date, to: days.at(-1).date, days: days.length, accepted, zeroDays: samples.filter((s) => !s).length, mean: accepted / days.length, trials };
  const sim = monteCarlo(samples, order.length, { trials });
  if (!sim) return { basis, items: [] };
  const at = (n) => (n === null ? null : { days: n, date: addWorkdays(today, n) });
  return {
    basis,
    items: order.map((i, k) => ({ id: i.id, title: i.title, status: i.status, position: k + 1, p50: at(sim[k].p50), p85: at(sim[k].p85), p95: at(sim[k].p95) })),
  };
}

export function render(rows, items, n) {
  const f = (x) => (x === null ? '-' : x.toFixed(1).replace('.', ','));
  const ids = (status) => items.filter((i) => i.status === status).map((i) => i.id);
  const verifying = ids('verifying');
  const fc = forecast(rows, n);
  const list = (xs) => (xs.length ? `${xs.length} (${xs.join(', ')})` : '0');
  const lines = [
    '# Painel de fluxo',
    '',
    '| Semana (segunda) | Itens aceitos | Tempo de laço (dias) | Tempo total (dias) | Retrabalho |',
    '|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.week} | ${r.accepted} | ${f(r.loopTime)} | ${f(r.leadTime)} | ${Math.round(r.rework * 100)}% |`),
    '',
    `Em construção: ${list(ids('building'))}.`,
    `Esperando verificação ou aceite: ${list(verifying)}.`,
    `Prontas para puxar: ${ids('ready').length}. Em rascunho: ${ids('draft').length}.`,
  ];
  if (verifying.length) lines.push('Terminar antes de começar: verifique o que está esperando antes de puxar item novo.');
  if (fc) lines.push(`Previsão: entre ${fc.min} e ${fc.max} itens por semana (${fc.weeks === 1 ? 'última semana' : `últimas ${fc.weeks} semanas`}).`);
  else lines.push('Previsão: ainda não há semana com item aceito.');
  return lines.join('\n') + '\n';
}

/** Front matter of every intent file in <dir>/intents; files starting with _ are templates. */
export function readIntents(dir) {
  const folder = join(dir, 'intents');
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((f) => f.endsWith('.md') && !f.startsWith('_'))
    .sort()
    .map((f) => parseFrontMatter(readFileSync(join(folder, f), 'utf8')))
    .filter(Boolean);
}

// Compared as URLs: a bundler may give this module a URL that is not a file path.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({
    options: { dir: { type: 'string', default: 'data' }, weeks: { type: 'string', default: '4' }, out: { type: 'string' } },
  });
  const items = readIntents(values.dir);
  const text = render(weekMetrics(items), items, Number(values.weeks));
  if (values.out) writeFileSync(values.out, text);
  else console.log(text);
}
