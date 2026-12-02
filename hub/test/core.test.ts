import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sql } from 'drizzle-orm';
import { accountByName, createApiToken, memberByApiToken, memberOf, revokeApiToken, validSignature } from '../server/core/auth.ts';
import { rowsOf } from '../server/core/db.ts';
import { idsIn, receiveDelivery } from '../server/core/github-webhook.ts';
import { importFolder } from '../server/core/seed.ts';
import * as t from '../server/core/schema.ts';
import { ALINE, BRUNO, EXAMPLES, kit, MARTA, testHub } from './helpers.ts';

test('the loop runs on the database with the kit rules, and each save is a new version', async () => {
  const { hub, db, database } = await testHub();
  const created = await hub.call(ALINE, 'test', 'create_intent', { title: 'Cancelar pedido', requested_by: 'Marta', problem: 'Clientes pedem cancelamento por e-mail.', examples: EXAMPLES, risk: 'high' });
  assert.ok(created.ok, created.text);
  assert.match(created.text, /I-001/);

  // A rule from the kit: evidence before verifying, so building -> verifying is refused.
  assert.ok((await hub.call(ALINE, 'test', 'set_status', { id: 'I-001', status: 'ready' })).ok);
  assert.ok((await hub.call(ALINE, 'test', 'set_status', { id: 'I-001', status: 'building' })).ok);
  const refused = await hub.call(ALINE, 'test', 'set_status', { id: 'I-001', status: 'verifying' });
  assert.equal(refused.ok, false);
  assert.match(refused.text, /falta a evidência/);

  assert.ok((await hub.call(ALINE, 'test', 'set_status', { id: 'I-001', status: 'verifying', evidence: 'teste cancel.spec.ts cobre 1 e 2: passou' })).ok);
  const own = await hub.call(ALINE, 'test', 'approve', { id: 'I-001' });
  assert.equal(own.ok, false, 'the owner does not approve their own work');
  assert.ok((await hub.call(BRUNO, 'test', 'approve', { id: 'I-001' })).ok);
  const accepted = await hub.call(MARTA, 'test', 'accept_delivery', { id: 'I-001' });
  assert.ok(accepted.ok, accepted.text);

  const [row] = await db.select().from(t.intents);
  assert.equal((row!.data as any).status, 'accepted');
  const versions = await db.select().from(t.intentVersions);
  assert.ok(versions.length >= 5, `versions: ${versions.length}`);
  const audit = await db.select().from(t.audit);
  assert.equal(audit.filter((a) => !a.ok).length, 2, 'refusals are audited too');
  await database.close();
});

test('a refused call writes nothing', async () => {
  const { hub, db, database } = await testHub();
  await hub.call(ALINE, 'test', 'create_intent', { title: 'X', requested_by: 'Marta', problem: 'p', examples: EXAMPLES });
  const before = rowsOf<{ n: number }>(await db.execute(sql`select count(*)::int as n from events`))[0]!.n;
  const r = await hub.call(ALINE, 'test', 'set_status', { id: 'I-001', status: 'dropped' });
  assert.equal(r.ok, false);
  const after = rowsOf<{ n: number }>(await db.execute(sql`select count(*)::int as n from events`))[0]!.n;
  assert.equal(after, before);
  await database.close();
});

test('the log and the audit only grow', async () => {
  const { hub, db, database } = await testHub();
  await hub.call(ALINE, 'test', 'record_decision', { title: 'Usar Postgres', decision: 'Postgres', why: 'robustez', decided_by: 'Aline' });
  await hub.call(ALINE, 'test', 'create_intent', { title: 'X', requested_by: 'Marta', problem: 'p', examples: EXAMPLES });
  const appendOnly = (err: any) => /só aceita inclusão/.test(String(err?.cause?.message ?? err?.message));
  await assert.rejects(db.execute(sql`update events set type = 'x'`), appendOnly);
  await assert.rejects(db.execute(sql`delete from audit`), appendOnly);
  await assert.rejects(db.execute(sql`delete from intent_versions`), appendOnly);
  await assert.rejects(db.execute(sql`truncate events`), appendOnly);
  await database.close();
});

test('roles: a client reaches only the client channel, and nobody acts in someone else\'s name', async () => {
  const { hub, database } = await testHub();
  const clientTools = (await hub.toolsFor(MARTA)).map((x) => x.name);
  assert.deepEqual(clientTools.sort(), ['accept_delivery', 'answer', 'confirm_request', 'my_panel', 'new_request', 'reject_delivery', 'search_my_history']);
  assert.equal((await hub.toolsFor(ALINE)).length, 36);
  const r = await hub.call(MARTA, 'test', 'create_intent', { title: 'x' });
  assert.equal(r.ok, false);
  const other = await hub.call(ALINE, 'test', 'checkin', { person: 'Bruno', did: 'a', next: 'b' });
  assert.equal(other.ok, false);
  assert.match(other.text, /não pode registrar em nome de Bruno/);
  await database.close();
});

test('AI tokens: hashed, usable until revoked', async () => {
  const { db, database, project } = await testHub();
  const aline = (await memberOf(db, (await accountByName(db, 'Aline'))!, project.slug))!;
  const { token, id } = await createApiToken(db, aline, 'Claude Code');
  assert.match(token, /^aigile_/);
  const rows = await db.select().from(t.apiTokens);
  assert.ok(!JSON.stringify(rows).includes(token), 'the token itself is not stored');
  const found = await memberByApiToken(db, token);
  assert.deepEqual([found?.name, found?.role, found?.project.slug], ['Aline', 'team', project.slug]);
  assert.equal(await memberByApiToken(db, 'aigile_wrong'), undefined);
  assert.ok(await revokeApiToken(db, aline, id));
  assert.equal(await memberByApiToken(db, token), undefined);
  await database.close();
});

test('GitHub webhooks: signature, dedupe, and links to intents', async () => {
  const { db, database, project } = await testHub();
  assert.ok(validSignature('s3cret', '{"a":1}', 'sha256=' + (await import('node:crypto')).createHmac('sha256', 's3cret').update('{"a":1}').digest('hex')));
  assert.equal(validSignature('s3cret', '{"a":1}', 'sha256=00'), false);
  assert.equal(validSignature('', '{}', undefined), false);
  assert.deepEqual(idsIn('feat/i-007-login', 'Fix I-12'), ['I-007']);

  const repository = { full_name: 'acme/app' };
  const pr = { repository, pull_request: { number: 12, title: 'I-001 cancelar pedido', head: { ref: 'i-001-cancelar', sha: 'abc123' }, state: 'open', html_url: 'https://github.com/acme/app/pull/12', user: { login: 'aline-gh' }, updated_at: '2026-11-24T10:00:00Z' } };
  const repos = [project];
  assert.equal((await receiveDelivery(db, { id: 'd1', event: 'pull_request', payload: pr, projects: repos })).links, 1);
  assert.equal((await receiveDelivery(db, { id: 'd1', event: 'pull_request', payload: pr, projects: repos })).status, 'duplicate');
  const check = { repository, check_run: { id: 99, name: 'test', status: 'completed', conclusion: 'success', head_sha: 'abc123', html_url: 'https://x' } };
  assert.equal((await receiveDelivery(db, { id: 'd2', event: 'check_run', payload: check, projects: repos })).links, 1);
  const other = { repository: { full_name: 'evil/repo' }, pull_request: { ...pr.pull_request } };
  assert.equal((await receiveDelivery(db, { id: 'd3', event: 'pull_request', payload: other, projects: repos })).status, 'ignored');
  const links = await db.select().from(t.githubLinks);
  assert.deepEqual(links.map((l) => `${l.intentId} ${l.kind} ${l.state}`).sort(), ['I-001 check success', 'I-001 pr open']);
  await database.close();
});

test('the demo week imports from the kit files', async () => {
  const { db, hub, database, project } = await testHub();
  const r = await importFolder(db, kit('demo/seed'), { projectId: project.id });
  assert.ok(r.imported);
  assert.ok(r.intents >= 8 && r.events > 20, JSON.stringify(r));
  const again = await importFolder(db, kit('demo/seed'), { projectId: project.id });
  assert.equal(again.imported, false, 'never imports over existing data');
  const status = await hub.call(ALINE, 'test', 'status');
  assert.ok(status.ok);
  assert.match(status.text, /I-00/);
  await database.close();
});

test('importing a missing folder fails and leaves the database ready for a real import', async () => {
  const { db, database, project } = await testHub();
  await assert.rejects(importFolder(db, kit('demo/nao-existe'), { projectId: project.id }), /não existe/);
  await db.insert(t.queue).values({ projectId: project.id, ordered: [], unordered: [], updatedAt: new Date().toISOString() });
  const r = await importFolder(db, kit('demo/seed'), { projectId: project.id });
  assert.ok(r.imported && r.intents > 0, 'a leftover queue row does not block the import');
  await database.close();
});
