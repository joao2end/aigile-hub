// The hub panel: a web page to study how Aigile moves (the loop, the rites, the client channel,
// the memory). It is not part of the framework: in Aigile people ask the AI, and nobody updates a
// board. The page only reads the hub; to act, it calls the same MCP tools an assistant would,
// with the caller's own token, so every rule is enforced as usual.
//   GET  /painel                 the page (no data in it)
//   GET  /painel/estado          the hub as JSON, for a team token
//   GET  /painel/demo            demo only: the people and their tokens, and the hub's clock
//   POST /painel/demo/dia        demo only: moves the clock to the next workday, 9:00
import { cpSync, existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { sha256 } from './config.mjs';
import { Store } from './store.mjs';

const here = (file) => fileURLToPath(new URL(file, import.meta.url));
export const PANEL_HTML = () => readFileSync(here('./panel.html'), 'utf8');

/** Everything the panel shows, read from the store. */
export function panelState(store, config) {
  return {
    name: config.name,
    today: store.today(),
    now: store.now().toISOString(),
    queue: store.queue(),
    intents: store.intents(),
    events: store.events().map(({ transcript, ...e }) => (transcript ? { ...e, transcript_chars: transcript.length } : e)),
    openQuestions: store.openQuestions(),
    harness: store.harness(),
    people: config.people.map((p) => ({ name: p.name, role: p.role })),
  };
}

const DAY = 24 * 3600 * 1000;
/** 9:00 UTC of the next workday after `date`. */
function nextWorkday(date) {
  const d = new Date(date);
  d.setUTCHours(9, 0, 0, 0);
  do d.setTime(d.getTime() + DAY); while ([0, 6].includes(d.getUTCDay()));
  return d;
}

/**
 * A demo hub: a fresh copy of demo/seed (a simulated week, replayed through the hub tools by
 * docs/tools/replay_in_hub.mjs), people with throwaway tokens, and a clock that starts on the next
 * workday after the last event and runs in real time until someone moves it to the next day.
 */
export function createDemo({ seed = here('../demo/seed'), dir } = {}) {
  const folder = dir ?? mkdtempSync(join(tmpdir(), 'aigile-demo-'));
  if (existsSync(seed)) cpSync(seed, folder, { recursive: true });
  const probe = new Store(folder);
  const events = probe.events();
  const last = events.length ? new Date(events.at(-1).at) : new Date();
  const clock = { base: nextWorkday(last).getTime(), startedAt: Date.now() };
  const now = () => new Date(clock.base + (Date.now() - clock.startedAt));
  const store = new Store(folder, now);

  const clients = new Set(events.filter((e) => e.channel === 'client').map((e) => e.by));
  for (const i of store.intents()) if (i.requested_by) clients.add(i.requested_by);
  const team = new Set(events.filter((e) => e.type === 'checkin').map((e) => e.by));
  for (const c of team) clients.delete(c);
  const people = [...[...team].map((name) => ({ name, role: 'team' })), ...[...clients].map((name) => ({ name, role: 'client' }))]
    .map((p) => ({ ...p, token: `demo_${randomBytes(12).toString('base64url')}` }));
  const config = {
    name: 'Hub Aigile · demonstração',
    repositories: [],
    people: people.map(({ token, ...p }) => ({ ...p, token_sha256: sha256(token) })),
  };
  const nextDay = () => {
    clock.base = nextWorkday(now()).getTime();
    clock.startedAt = Date.now();
    return store.today();
  };
  return { folder, store, config, people, nextDay };
}
