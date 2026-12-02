// Imports a hub kept in files (the kit's data folder, or the demo week in kit/hub/demo/seed) into
// an empty database. Reading goes through the kit's own Store, so both read the files the same way.
import { existsSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { Store } from 'aigile-kit/hub/lib/store.mjs';
import type { Db } from './db.ts';
import { rowsOf } from './db.ts';
import type { Role } from './hub.ts';
import * as t from './schema.ts';

export interface SeedResult { imported: boolean; intents: number; events: number; people: { name: string; role: Role; function: string }[] }

/**
 * People of a demo folder: whoever checks in is team; whoever uses the client channel or asks for an
 * intent is a client. The function comes from what each one did: creating intents or talking to
 * the client is the intent owner's work, changing the harness is the harness keeper's, the rest builds.
 */
export function peopleOf(store: any) {
  const events = store.events() as any[];
  const team = new Set(events.filter((e) => e.type === 'checkin').map((e) => e.by as string));
  const clients = new Set(events.filter((e) => e.channel === 'client').map((e) => e.by as string));
  for (const i of store.intents()) if (i.requested_by) clients.add(i.requested_by);
  for (const c of team) clients.delete(c);
  const did = (name: string, ...types: string[]) => events.some((e) => e.by === name && types.includes(e.type));
  const teamFunction = (name: string) => {
    const main = did(name, 'intent_created', 'client_conversation') ? 'Dono da intenção' : 'Construtor';
    return did(name, 'harness_change') ? `${main} · Guardião do harness` : main;
  };
  return [
    ...[...team].map((name) => ({ name, role: 'team' as Role, function: teamFunction(name) })),
    ...[...clients].map((name) => ({ name, role: 'client' as Role, function: 'Cliente' })),
  ];
}

/** Imports the folder into one project, only while that project has no intent and no record. */
export async function importFolder(db: Db, dir: string, { projectId, by = 'importação' }: { projectId: number; by?: string }): Promise<SeedResult> {
  if (!existsSync(dir)) throw new Error(`pasta para importar não existe: ${dir}`);
  const store = new Store(dir);
  const people = peopleOf(store);
  const [count] = rowsOf<{ n: number }>(await db.execute(sql`select (select count(*) from intents where project_id = ${projectId}) + (select count(*) from events where project_id = ${projectId}) as n`));
  if (Number(count?.n) > 0) return { imported: false, intents: 0, events: 0, people };
  const intents = store.intents() as unknown as { id: string; file?: string; [k: string]: unknown }[];
  const events = store.events();
  await db.transaction(async (tx) => {
    const at = new Date().toISOString();
    for (const i of intents) {
      const { file: _f, ...data } = i;
      await tx.insert(t.intents).values({ projectId, id: i.id, data, version: 1, updatedAt: at });
      await tx.insert(t.intentVersions).values({ projectId, intentId: i.id, version: 1, data, savedBy: by, via: 'system', at });
    }
    const q = store.queue();
    await tx.insert(t.queue).values({ projectId, ordered: q.ordered, unordered: q.unordered, updatedAt: at })
      .onConflictDoUpdate({ target: t.queue.projectId, set: { ordered: q.ordered, unordered: q.unordered, updatedAt: at } });
    const harness = store.harness();
    if (harness) await tx.insert(t.harnessVersions).values({ projectId, text: harness, savedBy: by, via: 'system', at });
    for (const e of events) {
      const { ref: _r, ...data } = e;
      await tx.insert(t.events).values({ projectId, id: e.id, at: e.at, type: e.type, by: e.by, data });
    }
  });
  return { imported: true, intents: intents.length, events: events.length, people };
}
