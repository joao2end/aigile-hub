// The hub store: every Aigile artifact lives in one data folder of the hub, outside the product
// repositories (the hub reads those through GitHub, lib/github.mjs).
//   intents/<id>-<slug>.md   one file per intent (front matter + sections)
//   queue.md                 the ordered intent queue
//   harness.md               the harness: map, golden rules, changes
//   log/<date>-<person>.jsonl  append-only events: decisions, questions, answers, check-ins,
//                            and what the client did through the client channel
// One log file per person and day, so two people never edit the same file.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FIELDS = ['id', 'title', 'status', 'requested_by', 'owner', 'approved_by', 'risk', 'created', 'started', 'accepted', 'reopened', 'ui'];
const SECTIONS = ['Problema', 'Exemplos de aceite', 'Fora do escopo', 'Evidência'];
export const STATUSES = ['draft', 'ready', 'building', 'verifying', 'accepted', 'dropped'];

export const slug = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** Same person whatever the case, accents or e-mail suffix. */
export const samePerson = (a, b) => slug(String(a ?? '').replace(/<.*>/, '')) === slug(String(b ?? '').replace(/<.*>/, ''));

export function parseIntent(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) return null;
  const intent = { sections: {} };
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_]+):\s*(.*)$/.exec(line);
    if (kv) intent[kv[1]] = kv[2].trim().replace(/^["']|["']$/g, '');
  }
  const body = m[2].replace(/<!--[\s\S]*?-->/g, '');
  const parts = body.split(/^## +(.+)$/m);
  for (let i = 1; i < parts.length; i += 2) intent.sections[parts[i].trim()] = parts[i + 1].trim();
  return intent;
}

export function serializeIntent(intent) {
  const head = FIELDS.map((k) => `${k}: ${intent[k] ?? ''}`.trimEnd());
  const names = [...SECTIONS, ...Object.keys(intent.sections).filter((s) => !SECTIONS.includes(s))];
  const body = names.filter((n) => intent.sections[n] !== undefined).map((n) => `## ${n}\n\n${intent.sections[n]}\n`);
  return `---\n${head.join('\n')}\n---\n\n${body.join('\n')}`;
}

/** Numbered or bulleted lines of a section. */
export const listItems = (text = '') => text.split(/\r?\n/).map((l) => /^\s*(?:\d+[.)]|[-*])\s+(.+)$/.exec(l)?.[1]).filter(Boolean);

/** The acceptance examples of an intent, as the client confirms them (whitespace and numbering ignored). */
export const examplesKey = (intent) => listItems(intent.sections?.['Exemplos de aceite']).map((x) => x.trim()).join('\n');

/**
 * The client's latest word on a draft, marked stale when the examples changed after it: a
 * confirmation counts only for the examples the client actually saw.
 */
export function confirmationOf(confirmed, intent) {
  const c = confirmed.get(intent.id);
  if (!c) return null;
  return c.examples === undefined || c.examples === examplesKey(intent) ? c : { ...c, stale: true };
}

/** True while the client's confirmation of the current examples stands. */
export const isConfirmed = (confirmed, intent) => Boolean(confirmationOf(confirmed, intent)?.ok && !confirmationOf(confirmed, intent).stale);

export class Store {
  constructor(dir, now = () => new Date()) {
    this.dir = dir;
    this.now = now;
  }

  today() {
    return this.now().toISOString().slice(0, 10);
  }

  /** The same store for one identified caller: events they record for someone else say so. */
  as(person) {
    const scoped = Object.create(this);
    scoped.recordedBy = person;
    return scoped;
  }

  // ---------- intents ----------

  intentFiles() {
    const folder = join(this.dir, 'intents');
    if (!existsSync(folder)) return [];
    return readdirSync(folder).filter((f) => f.endsWith('.md') && !f.startsWith('_')).sort();
  }

  intents() {
    return this.intentFiles().map((file) => {
      const intent = parseIntent(readFileSync(join(this.dir, 'intents', file), 'utf8'));
      return intent && { ...intent, file: `intents/${file}` };
    }).filter(Boolean);
  }

  intent(id) {
    const found = this.intents().find((i) => i.id.toLowerCase() === String(id).toLowerCase());
    if (!found) throw new Error(`Intenção não encontrada: ${id}`);
    return found;
  }

  saveIntent(intent) {
    mkdirSync(join(this.dir, 'intents'), { recursive: true });
    const file = intent.file ?? `intents/${intent.id}-${slug(intent.title).slice(0, 40)}.md`;
    const { file: _file, ...data } = intent;
    writeFileSync(join(this.dir, file), serializeIntent(data));
    return file;
  }

  nextIntentId() {
    const max = this.intents().reduce((n, i) => Math.max(n, Number(/^I-(\d+)$/.exec(i.id)?.[1] ?? 0)), 0);
    return `I-${String(max + 1).padStart(3, '0')}`;
  }

  // ---------- queue ----------

  queue() {
    const path = join(this.dir, 'queue.md');
    const text = existsSync(path) ? readFileSync(path, 'utf8') : '';
    const [ordered = '', unordered = ''] = text.split(/^## +A ordenar.*$/m);
    const ids = (s) => [...s.matchAll(/\bI-\d+\b/g)].map((x) => x[0]).filter((id, i, all) => all.indexOf(id) === i);
    const known = new Set(this.intents().filter((i) => !['accepted', 'dropped'].includes(i.status)).map((i) => i.id));
    return { ordered: ids(ordered).filter((id) => known.has(id)), unordered: ids(unordered).filter((id) => known.has(id)) };
  }

  saveQueue({ ordered, unordered }) {
    const byId = new Map(this.intents().map((i) => [i.id, i]));
    const line = (id) => `[${id} ${byId.get(id)?.title ?? ''}](${byId.get(id)?.file ?? ''})`;
    writeFileSync(join(this.dir, 'queue.md'), [
      '# Fila de intenções',
      '',
      'Mantida pelo servidor aigile-work. O topo é o item de maior valor conhecido.',
      '',
      '## Ordenada',
      '',
      ...ordered.map((id, i) => `${i + 1}. ${line(id)}`),
      '',
      '## A ordenar',
      '',
      ...unordered.map((id) => `- ${line(id)}`),
      '',
    ].join('\n'));
  }

  // ---------- log ----------

  append(type, by, data = {}) {
    if (!by) throw new Error('Informe quem está registrando (by).');
    const folder = join(this.dir, 'log');
    mkdirSync(folder, { recursive: true });
    const file = `${this.today()}-${slug(by)}.jsonl`;
    const path = join(folder, file);
    const n = existsSync(path) ? readFileSync(path, 'utf8').split('\n').filter(Boolean).length + 1 : 1;
    const relayed = this.recordedBy && !samePerson(this.recordedBy, by) ? { recorded_by: this.recordedBy } : {};
    const event = { id: `${this.today()}-${slug(by)}-${n}`, at: this.now().toISOString(), type, by, ...relayed, ...data };
    appendFileSync(path, `${JSON.stringify(event)}\n`);
    return event;
  }

  events({ type, since } = {}) {
    const folder = join(this.dir, 'log');
    if (!existsSync(folder)) return [];
    return readdirSync(folder).filter((f) => f.endsWith('.jsonl')).sort()
      .flatMap((f) => readFileSync(join(folder, f), 'utf8').split('\n').filter(Boolean).map((l) => ({ ...JSON.parse(l), ref: `log/${f}` })))
      .filter((e) => (!type || e.type === type) && (!since || e.at.slice(0, 10) >= since))
      .sort((a, b) => a.at.localeCompare(b.at));
  }

  openQuestions() {
    const answered = new Set(this.events({ type: 'answer' }).map((e) => e.question));
    return this.events({ type: 'question' }).filter((q) => !answered.has(q.id));
  }

  /** The latest confirmation or correction the client gave to each draft, by intent id. */
  clientConfirmations() {
    const last = new Map();
    for (const e of this.events({ type: 'client_confirmation' })) last.set(e.intent, e);
    return last;
  }

  /** Latest check-in of each person. */
  latestCheckins() {
    const last = new Map();
    for (const e of this.events({ type: 'checkin' })) last.set(slug(e.by), e);
    return [...last.values()];
  }

  // ---------- harness ----------

  harness() {
    const path = join(this.dir, 'harness.md');
    return existsSync(path) ? readFileSync(path, 'utf8') : '';
  }

  saveHarness(text) {
    writeFileSync(join(this.dir, 'harness.md'), text);
  }
}
