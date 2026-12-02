// The same rules on a real Postgres (postgres-js driver). Run with TEST_DATABASE_URL pointing to a
// throwaway database whose name contains "test": the test wipes its public schema. Skipped otherwise.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sql } from 'drizzle-orm';
import { loadPlaybooks } from 'aigile-kit/hub/lib/playbooks.mjs';
import { accountByName, createApiToken, memberByApiToken, memberOf, syncPeople } from '../server/core/auth.ts';
import { openDatabase, rowsOf } from '../server/core/db.ts';
import { Hub } from '../server/core/hub.ts';
import { createProject } from '../server/core/projects.ts';
import { ALINE, BRUNO, EXAMPLES, kit, MARTA } from './helpers.ts';

const url = process.env.TEST_DATABASE_URL;

test('Postgres: migrations, the loop with concurrent calls, append-only, tokens', { skip: !url && 'TEST_DATABASE_URL not set' }, async () => {
  assert.match(new URL(url!).pathname, /test/i, 'TEST_DATABASE_URL must name a throwaway database with "test" in its name');
  const database = await openDatabase({ url });
  await database.exec('drop schema public cascade; create schema public;');
  await (await import('../server/core/db.ts')).migrate(database);
  const project = await createProject(database.db, { name: 'pg' });
  const other = await createProject(database.db, { name: 'outro' });
  const people = [{ name: 'Aline', role: 'team' as const }, { name: 'Bruno', role: 'team' as const }, { name: 'Marta', role: 'client' as const }];
  await syncPeople(database.db, project.id, people);
  await syncPeople(database.db, other.id, people);
  const playbooks = loadPlaybooks(kit('playbooks'));
  const hub = new Hub({ database, project, playbooks });
  const hub2 = new Hub({ database, project: other, playbooks });

  // Ten intents created at the same time: the lock keeps ids unique and nothing is lost.
  const created = await Promise.all(Array.from({ length: 10 }, (_, n) => hub.call(ALINE, 'test', 'create_intent', { title: `Item ${n}`, requested_by: 'Marta', problem: 'p', examples: EXAMPLES })));
  assert.ok(created.every((r) => r.ok), created.map((r) => r.text).join('\n'));
  const ids = rowsOf<{ id: string }>(await database.db.execute(sql`select id from intents where project_id = ${project.id} order by id`)).map((r) => r.id);
  assert.equal(new Set(ids).size, 10);

  // Two projects write at the same time, each under its own lock, and number their intents apart.
  const both = await Promise.all([hub, hub2, hub, hub2].map((h, n) => h.call(ALINE, 'test', 'create_intent', { title: `Par ${n}`, requested_by: 'Marta', problem: 'p', examples: EXAMPLES })));
  assert.ok(both.every((r) => r.ok), both.map((r) => r.text).join('\n'));
  const second = rowsOf<{ id: string }>(await database.db.execute(sql`select id from intents where project_id = ${other.id} order by id`)).map((r) => r.id);
  assert.deepEqual(second, ['I-001', 'I-002']);

  for (const [who, args] of [[ALINE, { status: 'ready' }], [ALINE, { status: 'building' }], [ALINE, { status: 'verifying', evidence: 'ok' }]] as const) {
    const r = await hub.call(who, 'test', 'set_status', { id: 'I-001', ...args });
    assert.ok(r.ok, r.text);
  }
  assert.ok((await hub.call(BRUNO, 'test', 'approve', { id: 'I-001' })).ok);
  assert.ok((await hub.call(MARTA, 'test', 'accept_delivery', { id: 'I-001' })).ok);
  assert.equal((await hub.call(ALINE, 'test', 'set_status', { id: 'I-002', status: 'verifying' })).ok, false);

  await assert.rejects(database.db.execute(sql`delete from events`), (e: any) => /só aceita inclusão/.test(String(e?.cause?.message ?? e?.message)));
  const aline = (await memberOf(database.db, (await accountByName(database.db, 'Aline'))!, other.slug))!;
  const { token } = await createApiToken(database.db, aline, 'pg');
  assert.equal((await memberByApiToken(database.db, token))?.project.slug, other.slug);
  await database.close();
});
