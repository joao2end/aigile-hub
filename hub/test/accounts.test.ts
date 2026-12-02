// Accounts, projects and real time, on an in-memory database: who may create an account, how an
// invitation puts someone in a project, Google sign-in, projects that never see each other, and
// what the interface is told when something changes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sql } from 'drizzle-orm';
import {
  acceptInvite, accountByEmail, accountByName, changePassword, createApiToken, createInvite, createReset, googleProfile, linkByToken,
  memberByApiToken, memberOf, membershipsOf, register, resetPassword, setClock, setMembership, setupAdmin, signInWithGoogle, signInWithPassword,
  type GoogleProfile,
} from '../server/core/auth.ts';
import { subscribe, type LiveEvent } from '../server/core/bus.ts';
import { migrate, openDatabase, rowsOf } from '../server/core/db.ts';
import { createProject, updateProject } from '../server/core/projects.ts';
import * as t from '../server/core/schema.ts';
import { ALINE, EXAMPLES, MARTA, testHub } from './helpers.ts';

const PASSWORD = 'uma senha comprida';
const refused = (status: number) => (err: any) => err?.status === status;
const idToken = (claims: object) => `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;
const google = (email: string, extra: Partial<GoogleProfile> = {}): GoogleProfile => ({ sub: `sub-${email}`, email, name: 'Carla Dias', givenName: 'Carla', ...extra });

test('a hub that already had data becomes project 1, with its people as members', async () => {
  const database = await openDatabase({ dataDir: 'memory://', migrateTo: 3 });
  await database.exec(`
    insert into people (name, role, function, github_login) values ('Aline', 'team', 'Dono da intenção', 'aline-gh'), ('Marta', 'client', null, null);
    insert into people (name, role, active) values ('Saiu', 'team', false);
    insert into api_tokens (person_id, label, token_sha256, prefix) values (1, 'antigo', 'abc', 'aigile_abc');
    insert into intents (id, data, version, updated_at) values ('I-001', '{"id":"I-001","title":"x","status":"draft","sections":{}}', 1, now());
    insert into intent_versions (intent_id, version, data, via, at) values ('I-001', 1, '{}', 'ui', now());
    insert into queue (id, ordered, unordered, updated_at) values (1, '[]', '["I-001"]', now());
    insert into harness_versions (text, via, at) values ('regras', 'ui', now());
    insert into events (id, at, type, by, data) values ('2026-11-23-aline-1', now(), 'decision', 'Aline', '{}');
    insert into audit (via, action, ok) values ('ui', 'login:dev', true);
    insert into github_links (intent_id, repo, kind, ref, at) values ('I-001', 'acme/app', 'pr', '1', now());
    insert into agent_conversations (id, person, provider, model, title) values ('c1', 'Aline', 'openai', 'm', 't');
  `);
  await migrate(database);
  const db = database.db;
  const [project] = await db.select().from(t.projects);
  assert.equal(project!.id, 1);
  assert.equal(project!.webhookSecret.length, 64);
  const aline = (await accountByName(db, 'Aline'))!;
  assert.deepEqual((await membershipsOf(db, aline.id)).map((m) => [m.project.id, m.role, m.function]), [[1, 'team', 'Dono da intenção']]);
  assert.equal((await membershipsOf(db, (await accountByName(db, 'Saiu'))!.id)).length, 0, 'whoever had left stays out');
  for (const table of ['intents', 'intent_versions', 'queue', 'harness_versions', 'events', 'audit', 'github_links', 'agent_conversations', 'api_tokens']) {
    const [row] = rowsOf<{ n: number }>(await db.execute(sql.raw(`select count(*)::int as n from ${table} where project_id = 1`)));
    assert.equal(row!.n, 1, table);
  }
  // The same intent id and record id now fit in another project.
  const other = await createProject(db, { name: 'Outro' });
  await db.insert(t.intents).values({ projectId: other.id, id: 'I-001', data: {}, version: 1, updatedAt: new Date().toISOString() });
  await db.insert(t.events).values({ projectId: other.id, id: '2026-11-23-aline-1', at: new Date().toISOString(), type: 'decision', by: 'Aline', data: {} });
  await database.close();
});

test('accounts: the first one administers the hub; after that an account needs an invitation', async () => {
  const { db, database, project } = await testHub();
  const admin = await setupAdmin(db, { name: 'Diana', email: 'Diana@Empresa.com', password: PASSWORD });
  assert.ok(admin.isAdmin);
  await assert.rejects(setupAdmin(db, { name: 'Outra', email: 'o@empresa.com', password: PASSWORD }), refused(409));

  await assert.rejects(register(db, { name: 'Eva', email: 'eva@empresa.com', password: PASSWORD }, { signup: 'invite' }), refused(403));
  await assert.rejects(register(db, { name: 'Eva', email: 'eva@empresa.com', password: PASSWORD, inviteToken: 'convite_falso' }, { signup: 'invite' }), refused(410));

  const invite = await createInvite(db, { project, email: 'eva@empresa.com', role: 'team', function: 'Construtor', createdBy: 'Diana' });
  assert.ok(!JSON.stringify(await db.select().from(t.invites)).includes(invite.token), 'only the hash of the link is stored');
  await assert.rejects(register(db, { name: 'Eva', email: 'outra@empresa.com', password: PASSWORD, inviteToken: invite.token }, { signup: 'invite' }), refused(403));
  await assert.rejects(register(db, { name: 'Eva', email: 'eva@empresa.com', password: 'curta', inviteToken: invite.token }, { signup: 'invite' }), refused(400));
  await assert.rejects(register(db, { name: 'ALINE', email: 'eva@empresa.com', password: PASSWORD, inviteToken: invite.token }, { signup: 'invite' }), refused(409));
  const eva = await register(db, { name: 'Eva', email: 'eva@empresa.com', password: PASSWORD, inviteToken: invite.token }, { signup: 'invite' });
  assert.deepEqual((await membershipsOf(db, eva.id)).map((m) => [m.project.slug, m.role, m.manager]), [[project.slug, 'team', false]]);
  assert.equal(await linkByToken(db, invite.token, 'invite'), undefined, 'an invitation works once');

  // With open sign-up an account exists, but reaches no project until someone adds it.
  const livre = await register(db, { name: 'Fábio', email: 'fabio@fora.com', password: PASSWORD }, { signup: 'open' });
  assert.equal(await memberOf(db, livre), undefined);
  await database.close();
});

test('passwords: hashed, checked, limited after repeated mistakes, replaced by a one-time link', async () => {
  const { db, database } = await testHub();
  const admin = await setupAdmin(db, { name: 'Diana', email: 'diana@empresa.com', password: PASSWORD });
  const [row] = await db.select().from(t.people).where(sql`id = ${admin.id}`);
  assert.match(row!.passwordHash!, /^scrypt\$/);
  assert.ok(!row!.passwordHash!.includes(PASSWORD));
  assert.equal((await signInWithPassword(db, 'DIANA@empresa.com', PASSWORD)).name, 'Diana');
  await assert.rejects(signInWithPassword(db, 'diana@empresa.com', 'errada errada'), refused(401));
  await assert.rejects(signInWithPassword(db, 'ninguem@empresa.com', PASSWORD), refused(401));

  await assert.rejects(changePassword(db, admin, 'errada errada', 'outra senha comprida'), refused(403));
  await changePassword(db, admin, PASSWORD, 'outra senha comprida');
  await assert.rejects(signInWithPassword(db, 'diana@empresa.com', PASSWORD), refused(401));

  const reset = await createReset(db, admin.id, 'Diana');
  await resetPassword(db, reset.token, 'terceira senha comprida');
  await assert.rejects(resetPassword(db, reset.token, 'quarta senha comprida'), refused(410));
  assert.equal((await signInWithPassword(db, 'diana@empresa.com', 'terceira senha comprida')).name, 'Diana');

  for (let n = 0; n < 8; n++) await assert.rejects(signInWithPassword(db, 'diana@empresa.com', 'errada errada', '10.0.0.9'), refused(401));
  await assert.rejects(signInWithPassword(db, 'diana@empresa.com', 'terceira senha comprida', '10.0.0.9'), refused(429));
  assert.equal((await signInWithPassword(db, 'diana@empresa.com', 'terceira senha comprida', '10.0.0.7')).name, 'Diana', 'another address is not held back');
  await database.close();
});

test('Google: the claims are checked, and an account is created only for whom the hub expects', async () => {
  const now = Date.parse('2026-11-30T12:00:00Z');
  const claims = { iss: 'https://accounts.google.com', aud: 'client-1', exp: now / 1000 + 600, nonce: 'n1', sub: '42', email: 'Carla@Empresa.com', email_verified: true, name: 'Carla Dias', given_name: 'Carla' };
  const check = (c: object) => googleProfile(idToken(c), { clientId: 'client-1', nonce: 'n1', now });
  assert.deepEqual(check(claims), { sub: '42', email: 'carla@empresa.com', name: 'Carla Dias', givenName: 'Carla' });
  for (const bad of [{ aud: 'other-client' }, { iss: 'https://evil.example' }, { exp: now / 1000 - 1 }, { nonce: 'n2' }, { email_verified: false }]) {
    assert.throws(() => check({ ...claims, ...bad }), (e: any) => e.status === 400 || e.status === 403, JSON.stringify(bad));
  }
  assert.throws(() => googleProfile('lixo', { clientId: 'client-1', nonce: 'n1', now }), refused(400));

  const { db, database, project } = await testHub();
  const closed = { signup: 'invite' as const, allowedDomains: [] };
  await assert.rejects(signInWithGoogle(db, google('carla@empresa.com'), closed), refused(403));

  // An invitation addressed to the e-mail Google verified is enough, with no link.
  await createInvite(db, { project, email: 'carla@empresa.com', role: 'client', createdBy: 'Aline' });
  const carla = await signInWithGoogle(db, google('carla@empresa.com'), closed);
  assert.equal(carla.name, 'Carla');
  assert.deepEqual((await membershipsOf(db, carla.id)).map((m) => m.role), ['client']);
  assert.equal((await signInWithGoogle(db, google('carla@empresa.com'), closed)).id, carla.id, 'the second time it is the same account');

  // An accepted domain signs up with no invitation and no project; a taken name gets the full one.
  const outra = await signInWithGoogle(db, google('carla.souza@acme.com', { name: 'Carla Souza' }), { signup: 'invite', allowedDomains: ['acme.com'] });
  assert.equal(outra.name, 'Carla Souza');
  assert.equal(await memberOf(db, outra), undefined);

  // An invitation for someone else is not used by whoever holds the link.
  const alheio = await createInvite(db, { project, email: 'dono@empresa.com', role: 'team', manager: true, createdBy: 'Aline' });
  await assert.rejects(signInWithGoogle(db, google('intruso@fora.com'), { ...closed, inviteToken: alheio.token }), refused(403));

  // Google never takes over an account that has a password: that account connects Google itself.
  const eva = await register(db, { name: 'Eva', email: 'eva@fora.com', password: PASSWORD }, { signup: 'open' });
  await assert.rejects(signInWithGoogle(db, google('eva@fora.com'), closed), refused(409));
  const linked = await signInWithGoogle(db, google('eva@fora.com'), { ...closed, linkTo: eva });
  assert.ok(linked.hasGoogle);
  assert.equal((await signInWithGoogle(db, google('eva@fora.com'), closed)).id, eva.id);
  await assert.rejects(signInWithGoogle(db, google('eva@fora.com'), { ...closed, linkTo: carla }), refused(409));
  await database.close();
});

test('projects never see each other, and a token works only in its project, while the person is in it', async () => {
  const { db, database, hub, hubFor, project } = await testHub();
  const second = await createProject(db, { name: 'Loja nova', repositories: ['acme/loja'] });
  assert.equal(second.slug, 'loja-nova');
  assert.deepEqual(second.repositories, [{ id: 'loja', github: 'acme/loja' }]);
  await assert.rejects(createProject(db, { name: 'X', repositories: ['sem-barra'] }), refused(400));
  const hub2 = hubFor(second);
  const aline = (await accountByName(db, 'Aline'))!;
  const marta = (await accountByName(db, 'Marta'))!;
  await setMembership(db, second.id, aline.id, { role: 'team', manager: true });
  // The same person may be a client in one project and part of the team in another.
  await setMembership(db, second.id, marta.id, { role: 'team' });

  assert.ok((await hub.call(ALINE, 'test', 'create_intent', { title: 'Do primeiro', requested_by: 'Marta', problem: 'p', examples: EXAMPLES })).ok);
  const created = await hub2.call(ALINE, 'test', 'create_intent', { title: 'Do segundo', requested_by: 'Aline', problem: 'p', examples: EXAMPLES });
  assert.match(created.text, /I-001/, 'each project numbers its own intents');
  assert.match((await hub2.call(ALINE, 'test', 'get_intent', { id: 'I-001' })).text, /Do segundo/);
  assert.doesNotMatch((await hub2.call(ALINE, 'test', 'search', { query: 'primeiro' })).text, /Do primeiro/);
  assert.equal((await hub2.toolsFor({ name: 'Marta', role: 'team' })).length, 36);
  assert.equal((await hub.call(MARTA, 'test', 'reorder_queue', { ids: ['I-001'] })).ok, false, 'still a client in the first project');
  const audit = await db.select().from(t.audit);
  assert.deepEqual([...new Set(audit.map((a) => a.projectId))].sort(), [project.id, second.id]);

  const member = (await memberOf(db, aline, second.slug))!;
  const { token } = await createApiToken(db, member, 'Claude Code');
  assert.equal((await memberByApiToken(db, token))?.project.slug, 'loja-nova');
  await setMembership(db, second.id, aline.id, { role: 'team', active: false });
  assert.equal(await memberByApiToken(db, token), undefined, 'out of the project, the token stops');
  await setMembership(db, second.id, aline.id, { role: 'team' });
  await updateProject(db, second.id, { archived: true });
  assert.equal(await memberByApiToken(db, token), undefined, 'an archived project is reached by nobody');
  await database.close();
});

test('an existing account joins a project through an invitation, and keeps being a manager', async () => {
  const { db, database, project } = await testHub();
  const second = await createProject(db, { name: 'Segundo' });
  const bruno = (await accountByName(db, 'Bruno'))!;
  await setMembership(db, second.id, bruno.id, { role: 'team', manager: true });
  const invite = (await linkByToken(db, (await createInvite(db, { project: second, role: 'team', function: 'Guardião do harness', createdBy: 'Aline' })).token, 'invite'))!;
  await acceptInvite(db, invite, bruno);
  const m = (await membershipsOf(db, bruno.id)).find((x) => x.project.id === second.id)!;
  assert.deepEqual([m.function, m.manager], ['Guardião do harness', true]);
  await assert.rejects(acceptInvite(db, invite, (await accountByName(db, 'Aline'))!), refused(410));
  assert.equal((await accountByEmail(db, 'ninguem@x.com')), undefined);
  assert.ok(project.id !== second.id);
  await database.close();
});

test('real time: a write tells the people of that project, once; a read or a refusal tells nobody', async () => {
  const { db, database, hub, hubFor, project } = await testHub();
  const second = await createProject(db, { name: 'Segundo' });
  await setMembership(db, second.id, (await accountByName(db, 'Aline'))!.id, { role: 'team' });
  const here: LiveEvent[] = [];
  const there: LiveEvent[] = [];
  const stop = subscribe(project.id, (e) => here.push(e));
  const stop2 = subscribe(second.id, (e) => there.push(e));

  await hub.call(ALINE, 'mcp', 'status');
  assert.equal((await hub.call(ALINE, 'mcp', 'set_status', { id: 'I-404', status: 'ready' })).ok, false);
  assert.equal(here.length, 0);

  await hub.call(ALINE, 'mcp', 'create_intent', { title: 'Cancelar pedido', requested_by: 'Marta', problem: 'p', examples: EXAMPLES });
  assert.equal(here.length, 1);
  assert.deepEqual([here[0]!.by, here[0]!.via, here[0]!.action, here[0]!.intents], ['Aline', 'mcp', 'create_intent', ['I-001']]);
  assert.equal(there.length, 0, 'the other project hears nothing');

  await hubFor(second).call(ALINE, 'ui', 'record_decision', { title: 'Usar Postgres', decision: 'Postgres', why: 'robustez', decided_by: 'Aline' });
  assert.deepEqual([here.length, there.length], [1, 1]);
  stop();
  stop2();
  await hub.call(ALINE, 'ui', 'record_decision', { title: 'Outra', decision: 'x', why: 'y', decided_by: 'Aline' });
  assert.equal(here.length, 1, 'after leaving, nothing arrives');
  await database.close();
});

test('a new project starts with the harness template; links are dated by the hub clock', async () => {
  const { database, db } = await testHub();
  const project = await createProject(db, { name: 'Com harness', createdBy: 'Aline', harness: '# Harness\n\nModelo.', at: new Date('2027-01-08T12:00:00Z') });
  const [h] = rowsOf<{ text: string; saved_by: string; via: string }>(await db.execute(sql`select text, saved_by, via from harness_versions where project_id = ${project.id}`));
  assert.deepEqual(h, { text: '# Harness\n\nModelo.', saved_by: 'Aline', via: 'system' });
  setClock(() => new Date('2027-01-08T12:00:00Z'));
  try {
    const invite = await createInvite(db, { project, email: 'x@exemplo.com', role: 'team', createdBy: 'Aline' });
    assert.equal(invite.expiresAt, '2027-01-15T12:00:00.000Z');
    assert.ok(await linkByToken(db, invite.token, 'invite'));
  } finally {
    setClock(() => new Date());
  }
  await database.close();
});
