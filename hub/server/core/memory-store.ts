// The kit's Store interface (kit/hub/lib/store.mjs) over state loaded from the database. A tool
// call runs against this object exactly as it runs against the kit's files, so the framework's
// rules live in one place (kit/hub/lib/tools-*.mjs). What the call changed is collected here and
// written back by hub.ts in the same transaction.
import { samePerson, slug } from 'aigile-kit/hub/lib/store.mjs';

export interface Intent {
  id: string;
  title: string;
  status: string;
  sections: Record<string, string>;
  file?: string;
  [key: string]: unknown;
}

export interface HubEvent {
  id: string;
  at: string;
  type: string;
  by: string;
  ref?: string;
  [key: string]: unknown;
}

export interface HubState {
  intents: Map<string, Intent>;
  queue: { ordered: string[]; unordered: string[] };
  events: HubEvent[];
  harness: string;
}

export interface Changes {
  intents: Set<string>;
  events: HubEvent[];
  queue: boolean;
  harness: boolean;
}

const clone = <T>(x: T): T => structuredClone(x);
export const intentRef = (id: string) => `intents/${id}`;
export const eventRef = (id: string) => `log/${id}`;

export class MemoryStore {
  // All mutable data sits in `s`, so the scoped copies made by as() share it.
  readonly s: { state: HubState; changes: Changes };
  readonly dir = 'banco de dados do hub';
  recordedBy?: string;

  readonly now: () => Date;
  constructor(state: HubState, now: () => Date = () => new Date()) {
    this.now = now;
    this.s = { state, changes: { intents: new Set(), events: [], queue: false, harness: false } };
  }

  get changes(): Changes {
    return this.s.changes;
  }

  today() {
    return this.now().toISOString().slice(0, 10);
  }

  as(person: string): MemoryStore {
    const scoped = Object.create(this) as MemoryStore;
    scoped.recordedBy = person;
    return scoped;
  }

  // ---------- intents ----------

  intents(): Intent[] {
    return [...this.s.state.intents.values()]
      .sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }))
      .map((i) => ({ ...clone(i), file: intentRef(i.id) }));
  }

  intent(id: string): Intent {
    const found = this.intents().find((i) => i.id.toLowerCase() === String(id).toLowerCase());
    if (!found) throw new Error(`Intenção não encontrada: ${id}`);
    return found;
  }

  saveIntent(intent: Intent) {
    const { file: _file, ...data } = intent;
    this.s.state.intents.set(intent.id, clone(data) as Intent);
    this.s.changes.intents.add(intent.id);
    return intentRef(intent.id);
  }

  nextIntentId() {
    const max = [...this.s.state.intents.keys()].reduce((n, id) => Math.max(n, Number(/^I-(\d+)$/.exec(id)?.[1] ?? 0)), 0);
    return `I-${String(max + 1).padStart(3, '0')}`;
  }

  // ---------- queue ----------

  queue() {
    const known = new Set([...this.s.state.intents.values()].filter((i) => !['accepted', 'dropped'].includes(i.status)).map((i) => i.id));
    const keep = (ids: string[]) => ids.filter((id, n) => known.has(id) && ids.indexOf(id) === n);
    return { ordered: keep(this.s.state.queue.ordered), unordered: keep(this.s.state.queue.unordered) };
  }

  saveQueue({ ordered, unordered }: { ordered: string[]; unordered: string[] }) {
    this.s.state.queue = { ordered: [...ordered], unordered: [...unordered] };
    this.s.changes.queue = true;
  }

  // ---------- log ----------

  append(type: string, by: string, data: Record<string, unknown> = {}) {
    if (!by) throw new Error('Informe quem está registrando (by).');
    const day = this.today();
    const prefix = `${day}-${slug(by)}-`;
    const n = this.s.state.events.filter((e) => e.id.startsWith(prefix) && /^\d+$/.test(e.id.slice(prefix.length))).length + 1;
    const relayed = this.recordedBy && !samePerson(this.recordedBy, by) ? { recorded_by: this.recordedBy } : {};
    const event: HubEvent = { id: `${prefix}${n}`, at: this.now().toISOString(), type, by, ...relayed, ...data };
    this.s.state.events.push(event);
    this.s.changes.events.push(event);
    return clone(event);
  }

  events({ type, since }: { type?: string; since?: string } = {}): HubEvent[] {
    return this.s.state.events
      .filter((e) => (!type || e.type === type) && (!since || e.at.slice(0, 10) >= since))
      .map((e) => ({ ...clone(e), ref: eventRef(e.id) }))
      .sort((a, b) => a.at.localeCompare(b.at));
  }

  openQuestions() {
    const answered = new Set(this.events({ type: 'answer' }).map((e) => e.question));
    return this.events({ type: 'question' }).filter((q) => !answered.has(q.id));
  }

  clientConfirmations() {
    const last = new Map<unknown, HubEvent>();
    for (const e of this.events({ type: 'client_confirmation' })) last.set(e.intent, e);
    return last;
  }

  latestCheckins() {
    const last = new Map<string, HubEvent>();
    for (const e of this.events({ type: 'checkin' })) last.set(slug(e.by), e);
    return [...last.values()];
  }

  // ---------- harness ----------

  harness() {
    return this.s.state.harness;
  }

  saveHarness(text: string) {
    this.s.state.harness = text;
    this.s.changes.harness = true;
  }
}

export const emptyState = (): HubState => ({ intents: new Map(), queue: { ordered: [], unordered: [] }, events: [], harness: '' });
