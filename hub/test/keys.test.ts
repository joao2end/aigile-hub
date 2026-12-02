// A person's own Anthropic key: sealed in the database, opened only with the server's master key and
// only for its owner, and the chat's "Claude com a sua chave" provider follows it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import { listProviders, openConversation } from '../server/core/agent/conversations.ts';
import { checkAnthropicKey, deleteKey, keyHint, loadKey, saveKey } from '../server/core/agent/keys.ts';
import { checkIntegration, deleteIntegration, integrationHints, loadIntegrations, saveIntegration } from '../server/core/integrations.ts';
import * as t from '../server/core/schema.ts';
import { masterKey, seal, unseal } from '../server/core/secrets.ts';
import { ALINE, testHub } from './helpers.ts';

const KEY = 'sk-ant-api03-' + 'a1B2c3D4e5F6g7H8i9J0'.repeat(3) + 'WXYZ';
const MASTER = 'uma chave mestra comprida o bastante para o teste 123';

test('sealing: only the same master key and the same owner open the value', () => {
  const key = masterKey(MASTER)!;
  const sealed = seal(KEY, key, 'account-key:anthropic:1');
  assert.ok(!sealed.includes(KEY));
  assert.equal(unseal(sealed, key, 'account-key:anthropic:1'), KEY);
  assert.equal(unseal(sealed, key, 'account-key:anthropic:2'), undefined);
  assert.equal(unseal(sealed, masterKey('outra chave mestra, também comprida o bastante')!, 'account-key:anthropic:1'), undefined);
  assert.notEqual(seal(KEY, key, 'x'), seal(KEY, key, 'x'));
  assert.equal(masterKey('curta'), undefined);
  assert.throws(() => checkAnthropicKey('sk-proj-abc'), /sk-ant-/);
});

test('a project integration is sealed per project and per field, and only opens there', async () => {
  const env = { AIGILE_SECRET_KEY: MASTER } as NodeJS.ProcessEnv;
  const { db, project } = await testHub();
  const GH = 'github_pat_' + 'Q'.repeat(50) + '1234';
  assert.throws(() => checkIntegration('github_token', 'senha'), /github_pat_/);
  assert.equal(await saveIntegration(db, project.id, 'github_token', GH, 'Aline', env), 'github_pat_…1234');
  await saveIntegration(db, project.id, 'anthropic_api_key', KEY, 'Aline', env);
  const rows = await db.select().from(t.projectSecrets);
  assert.ok(rows.every((r) => !r.sealed.includes(GH) && !r.sealed.includes(KEY)));
  assert.deepEqual(await loadIntegrations(db, project.id, env), { github_token: GH, anthropic_api_key: KEY });
  assert.deepEqual(Object.keys(await integrationHints(db, project.id)).sort(), ['anthropic_api_key', 'github_token']);
  // Copied to another project, or to another field of the same project, the sealed value does not open.
  const [other] = await db.insert(t.projects).values({ slug: 'outro', name: 'Outro', webhookSecret: 'x' }).returning();
  const gh = rows.find((r) => r.name === 'github_token')!;
  await db.insert(t.projectSecrets).values({ ...gh, projectId: other!.id });
  assert.deepEqual(await loadIntegrations(db, other!.id, env), {});
  await db.update(t.projectSecrets).set({ sealed: gh.sealed }).where(eq(t.projectSecrets.name, 'anthropic_api_key'));
  assert.deepEqual(await loadIntegrations(db, project.id, env), { github_token: GH });
  assert.deepEqual(await loadIntegrations(db, project.id, {} as NodeJS.ProcessEnv), {});
  await deleteIntegration(db, project.id, 'github_token');
  assert.deepEqual(await loadIntegrations(db, project.id, env), {});
});

test('a personal key is stored sealed, read back only by its owner, and turns on the personal provider', async () => {
  const env = { AIGILE_SECRET_KEY: MASTER } as NodeJS.ProcessEnv;
  const saved = process.env.AIGILE_SECRET_KEY;
  process.env.AIGILE_SECRET_KEY = MASTER;
  try {
    const { db, project } = await testHub();
    const [aline] = await db.select().from(t.people).where(eq(t.people.name, 'Aline'));
    const [bruno] = await db.select().from(t.people).where(eq(t.people.name, 'Bruno'));

    const own = () => listProviders({}).find((p) => p.id === 'anthropic-own')!;
    assert.match(own().unavailable ?? '', /Informe a sua chave/);

    assert.equal(await saveKey(db, aline!.id, KEY, env), 'sk-ant-…WXYZ');
    const [row] = await db.select().from(t.accountKeys);
    assert.ok(row && !row.sealed.includes(KEY) && !row.sealed.includes('a1B2c3'));
    assert.equal(await keyHint(db, aline!.id), 'sk-ant-…WXYZ');
    assert.equal(await loadKey(db, aline!.id, env), KEY);
    assert.equal(await loadKey(db, bruno!.id, env), undefined);
    // The sealed value moved to another account does not open there.
    await db.insert(t.accountKeys).values({ personId: bruno!.id, provider: 'anthropic', sealed: row!.sealed, hint: row!.hint });
    assert.equal(await loadKey(db, bruno!.id, env), undefined);
    // Without the master key nothing opens.
    assert.equal(await loadKey(db, aline!.id, {} as NodeJS.ProcessEnv), undefined);

    const withKey = { anthropic: await loadKey(db, aline!.id, env) };
    assert.equal(listProviders(withKey).find((p) => p.id === 'anthropic-own')!.unavailable, null);
    const conv = await openConversation(db, project.id, ALINE, undefined, 'anthropic-own', withKey);
    assert.equal(conv.provider.id, 'anthropic-own');

    await deleteKey(db, aline!.id);
    assert.equal(await keyHint(db, aline!.id), undefined);
    await assert.rejects(() => openConversation(db, project.id, ALINE, undefined, 'anthropic-own', {}), /Informe a sua chave/);
  } finally {
    if (saved === undefined) delete process.env.AIGILE_SECRET_KEY;
    else process.env.AIGILE_SECRET_KEY = saved;
  }
});
