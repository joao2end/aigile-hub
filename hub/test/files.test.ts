import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { filesOf } from 'aigile-kit/hub/lib/files.mjs';
import { attachTarget, canOpen } from '../server/core/attachments.ts';
import { createStorage, newFileKey, showsInline } from '../server/core/files.ts';
import { EXAMPLES, ALINE, BRUNO, MARTA, testHub } from './helpers.ts';

async function withIntent() {
  const env = await testHub();
  const r = await env.hub.call(ALINE, 'ui', 'create_intent', { title: 'Cancelar pedido', requested_by: 'Marta', problem: 'Marta quer cancelar.', examples: EXAMPLES });
  assert.ok(r.ok, r.text);
  return env;
}

/** What POST /api/files does after the upload: the record, in one transaction. */
const attach = (hub: Awaited<ReturnType<typeof testHub>>['hub'], who: typeof ALINE | typeof MARTA, kind: string, id: string, name = 'print.png') =>
  hub.record(who, 'ui', 'file:attach', { kind, id }, (store) => {
    const where = attachTarget(store, who, { kind, id });
    const e = store.append('file', who.name, { ...where, name, mime: 'image/png', size: 4, key: newFileKey(1, where, name) });
    return `Arquivo anexado [${e.id}]`;
  });

test('storage in a folder: what goes in comes out, and a key cannot leave the folder', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'aigile-files-'));
  try {
    const storage = createStorage({ AIGILE_FILES_DIR: dir });
    assert.equal(storage.kind, 'disk');
    const key = newFileKey(7, { intent: 'I-001' }, 'Relatório final (v2).pdf');
    assert.match(key, /^projects\/7\/intents\/I-001\/[0-9a-f-]{36}-Relato_rio_final_v2_.pdf$/);
    await storage.put(key, Buffer.from('conteúdo'), 'application/pdf');
    assert.equal((await storage.get(key)).toString(), 'conteúdo');
    await storage.delete(key);
    await assert.rejects(storage.get(key));
    await assert.rejects(storage.put('../fora.txt', Buffer.from('x'), 'text/plain'), /inválida/);
    assert.equal(createStorage({ AIGILE_S3_ENDPOINT: 'http://127.0.0.1:9000' }).kind, 's3');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('files: the team attaches to intents and meetings; a client only to their own open requests', async () => {
  const { hub } = await withIntent();
  const ok = await attach(hub, ALINE, 'intent', 'i-001');
  assert.ok(ok.ok, ok.text);
  assert.ok((await attach(hub, MARTA, 'intent', 'I-001', 'doc.pdf')).ok, 'Marta pediu a I-001');

  const meeting = await hub.call(ALINE, 'ui', 'record_meeting', { title: 'Alinhamento', kind: 'online', participants: ['Aline', 'Bruno'], summary: 'Conversa curta.' });
  assert.ok(meeting.ok, meeting.text);
  assert.ok((await attach(hub, BRUNO, 'meeting', 'm-001', 'slides.pdf')).ok);
  const client = await attach(hub, MARTA, 'meeting', 'M-001');
  assert.equal(client.ok, false);
  assert.match(client.text, /Só o time/);
  assert.match((await attach(hub, ALINE, 'meeting', 'M-009')).text, /Reunião não encontrada/);

  const store = await hub.snapshot();
  const files = filesOf(store, { intent: 'I-001' });
  assert.deepEqual(files.map((f: any) => [f.by, f.name]), [['Aline', 'print.png'], ['Marta', 'doc.pdf']]);
  assert.equal(filesOf(store, { meeting: 'M-001' }).length, 1);
  assert.ok(canOpen(store, MARTA, files[0]!), 'quem pediu abre os arquivos do pedido');
  assert.equal(canOpen(store, MARTA, filesOf(store, { meeting: 'M-001' })[0]!), false);
  assert.match((await hub.call(ALINE, 'ui', 'get_intent', { id: 'I-001' })).text, /## Arquivos anexados\n- print\.png/);

  // A refused record writes nothing and leaves its line in the audit.
  await hub.call(ALINE, 'ui', 'set_status', { status: 'dropped', id: 'I-001', reason: 'não vale a pena' });
  const closed = await attach(hub, ALINE, 'intent', 'I-001');
  assert.equal(closed.ok, false);
  assert.match(closed.text, /não recebe mais arquivos/);
  assert.equal(filesOf(await hub.snapshot(), { intent: 'I-001' }).length, 2);
});

test('removing a file asks for a reason, keeps the record and the client cannot do it', async () => {
  const { hub } = await withIntent();
  await attach(hub, ALINE, 'intent', 'I-001');
  const [file] = filesOf(await hub.snapshot(), { intent: 'I-001' }) as any[];
  assert.equal((await hub.call(MARTA, 'ui', 'remove_file', { file: file.id, reason: 'errado' })).ok, false);
  assert.equal((await hub.call(ALINE, 'ui', 'remove_file', { file: file.id, reason: ' ' })).ok, false);
  const r = await hub.call(BRUNO, 'ui', 'remove_file', { file: file.id, reason: 'print da tela errada' });
  assert.ok(r.ok, r.text);
  const store = await hub.snapshot();
  assert.equal(filesOf(store, { intent: 'I-001' }).length, 0);
  assert.equal(store.events({ type: 'file' }).length, 1, 'o registro original continua');
  assert.match((await hub.call(ALINE, 'ui', 'list_files', { intent: 'I-001' })).text, /não tem arquivo anexado/);
});

test('only safe types open in the browser', () => {
  assert.ok(showsInline('image/png'));
  assert.ok(showsInline('application/pdf'));
  assert.equal(showsInline('text/html'), false);
  assert.equal(showsInline('image/svg+xml'), false);
});
