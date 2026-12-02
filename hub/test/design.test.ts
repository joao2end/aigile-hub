// Interface specs of an intent: Figma frames and prototypes as append-only records, added through
// the hub's tools with the kit rules, and the rule that an intent touching the interface needs one.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { embedUrl, parseDesignUrl } from 'aigile-kit/hub/lib/design.mjs';
import { createFigma } from '../server/core/figma.ts';
import * as t from '../server/core/schema.ts';
import { ALINE, BRUNO, EXAMPLES, MARTA, testHub } from './helpers.ts';

test('links: Figma frames, branches, prototypes and Make files give the file key and node id', () => {
  assert.deepEqual(parseDesignUrl('https://www.figma.com/design/AbC123/App?node-id=12-34&t=x'),
    { url: 'https://www.figma.com/design/AbC123/App?node-id=12-34&t=x', kind: 'figma-design', file_key: 'AbC123', node_id: '12:34' });
  assert.equal(parseDesignUrl('https://www.figma.com/design/AbC123/branch/Br9/App?node-id=1-2').file_key, 'Br9');
  const proto = parseDesignUrl('https://www.figma.com/proto/Pq7/Fluxo?node-id=5-6&starting-point-node-id=5%3A6');
  assert.deepEqual([proto.kind, proto.file_key, proto.node_id], ['figma-proto', 'Pq7', '5:6']);
  const make = parseDesignUrl('https://www.figma.com/make/Mk1/Prot');
  assert.deepEqual([make.kind, make.file_key, make.node_id], ['figma-make', 'Mk1', '']);
  assert.equal(parseDesignUrl('https://app.protopie.io/p/abc').kind, 'prototype');
  assert.equal(embedUrl(parseDesignUrl('https://app.protopie.io/p/abc')), '');
  assert.equal(embedUrl(proto), 'https://embed.figma.com/proto/Pq7/Fluxo?node-id=5-6&starting-point-node-id=5%3A6&embed-host=aigile&scaling=contain');
  assert.equal(embedUrl(parseDesignUrl('https://www.figma.com/design/AbC123/App?node-id=12-34')), 'https://embed.figma.com/design/AbC123/App?node-id=12-34&embed-host=aigile&footer=false&page-selector=false');
  assert.equal(embedUrl(parseDesignUrl('https://www.figma.com/file/Old1/App')), 'https://embed.figma.com/design/Old1/App?embed-host=aigile&footer=false&page-selector=false');
  assert.match(embedUrl(make), /^https:\/\/www\.figma\.com\/embed\?embed_host=aigile&url=https%3A%2F%2Fwww\.figma\.com%2Fmake/);
  assert.throws(() => parseDesignUrl('figma'), /Link inválido/);
  assert.throws(() => parseDesignUrl('javascript:alert(1)'), /https/);
  assert.throws(() => parseDesignUrl('https://www.figma.com/files/recent'), /sem arquivo/);
});

test('an intent that touches the interface needs a spec to be ready; one without interface is not blocked', async () => {
  const { hub, db, database } = await testHub();
  await hub.call(ALINE, 'ui', 'create_intent', { title: 'Tela de cancelamento', requested_by: 'Marta', problem: 'p', examples: EXAMPLES, ui: 'yes' });
  await hub.call(ALINE, 'ui', 'create_intent', { title: 'Job de reembolso', requested_by: 'Marta', problem: 'p', examples: EXAMPLES });

  const refused = await hub.call(ALINE, 'ui', 'set_status', { id: 'I-001', status: 'ready' });
  assert.equal(refused.ok, false);
  assert.match(refused.text, /spec de interface/);
  assert.match((await hub.call(ALINE, 'ui', 'status', {})).text, /falta spec de interface/);
  assert.ok((await hub.call(ALINE, 'ui', 'set_status', { id: 'I-002', status: 'ready' })).ok, 'no interface, no spec needed');

  const url = 'https://www.figma.com/design/AbC123/App?node-id=12-34';
  const attached = await hub.call(BRUNO, 'ui', 'attach_design', { id: 'I-001', url, label: 'Tela de cancelamento' });
  assert.ok(attached.ok, attached.text);
  assert.equal((await hub.call(BRUNO, 'ui', 'attach_design', { id: 'I-001', url })).ok, false, 'the same link twice is refused');
  assert.equal((await hub.call(MARTA, 'ui', 'attach_design', { id: 'I-001', url })).ok, false, 'the client channel does not attach specs');

  const listed = (await hub.call(ALINE, 'ui', 'list_designs', { id: 'I-001' })).text;
  assert.match(listed, /Tela de cancelamento · Figma \(frame\) · nó 12:34 · .* · anexado por Bruno em 2026-11-23/);
  assert.match((await hub.call(ALINE, 'ui', 'get_intent', { id: 'I-001' })).text, /## Spec de interface\n- Tela de cancelamento/);
  assert.ok((await hub.call(ALINE, 'ui', 'set_status', { id: 'I-001', status: 'ready' })).ok);

  // The record is an event in the append-only log, with who attached it; the audit has the call.
  const events = (await db.select().from(t.events)).filter((e) => e.type === 'design_ref');
  assert.deepEqual(events.map((e) => [e.by, (e.data as any).file_key, (e.data as any).node_id, (e.data as any).intent]), [['Bruno', 'AbC123', '12:34', 'I-001']]);
  const audit = (await db.select().from(t.audit)).filter((a) => a.action === 'tool:attach_design');
  assert.deepEqual(audit.map((a) => [a.person, a.via, a.ok]), [['Bruno', 'ui', true], ['Bruno', 'ui', false], ['Marta', 'ui', false]]);
  await database.close();
});

test('attaching a spec marks the intent as touching the interface; removing one keeps the history', async () => {
  const { hub, db, database } = await testHub();
  await hub.call(ALINE, 'ui', 'create_intent', { title: 'X', requested_by: 'Marta', problem: 'p', examples: EXAMPLES });
  await hub.call(ALINE, 'ui', 'attach_design', { id: 'I-001', url: 'https://www.figma.com/proto/Pq7/Fluxo?node-id=5-6' });
  const [row] = await db.select().from(t.intents);
  assert.equal((row!.data as any).ui, 'yes');

  const id = (await db.select().from(t.events)).find((e) => e.type === 'design_ref')!.id;
  assert.equal((await hub.call(ALINE, 'ui', 'remove_design', { id: 'I-001', design: id })).ok, false, 'a reason is required');
  assert.ok((await hub.call(ALINE, 'ui', 'remove_design', { id: 'I-001', design: id, reason: 'link errado' })).ok);
  assert.match((await hub.call(ALINE, 'ui', 'list_designs', { id: 'I-001' })).text, /não tem spec de interface e mexe na interface/);
  const types = (await db.select().from(t.events)).map((e) => e.type);
  assert.ok(types.includes('design_ref') && types.includes('design_ref_removed'), 'both records stay');
  assert.equal((await hub.call(ALINE, 'ui', 'set_status', { id: 'I-001', status: 'ready' })).ok, false);
  assert.ok((await hub.call(ALINE, 'ui', 'update_intent', { id: 'I-001', ui: 'no' })).ok);
  assert.ok((await hub.call(ALINE, 'ui', 'set_status', { id: 'I-001', status: 'ready' })).ok, 'marked as no interface, it is not blocked');
  await database.close();
});

test('figma: without a token nothing is fetched; with one, name and thumbnail come from the REST API and are cached', async () => {
  const calls: string[] = [];
  const fakeFetch = async (url: string, init: { headers: Record<string, string> }) => {
    calls.push(url);
    assert.equal(init.headers['X-Figma-Token'], 'figd_test');
    const body = url.includes('/images/') ? { images: { '12:34': 'https://figma-alpha.s3/x.png' } } : { nodes: { '12:34': { document: { name: 'Cancelar pedido' } } } };
    return { ok: true, status: 200, json: async () => body };
  };
  const off = createFigma({ fetch: fakeFetch });
  assert.deepEqual(await off.preview('AbC123', '12:34'), { available: false });
  assert.equal(calls.length, 0);

  const on = createFigma({ token: 'figd_test', fetch: fakeFetch });
  assert.deepEqual(await on.preview('AbC123', '12:34'), { available: true, name: 'Cancelar pedido', thumbnail: 'https://figma-alpha.s3/x.png' });
  await on.preview('AbC123', '12:34');
  assert.equal(calls.length, 2, 'the second view comes from the cache');
  assert.match(calls.join(' '), /files\/AbC123\/nodes\?ids=12%3A34/);
  assert.equal((await on.preview('../etc', '')).available, false, 'odd keys never reach the API');

  const failing = createFigma({ token: 'figd_test', fetch: async () => ({ ok: false, status: 403, json: async () => ({}) }) });
  assert.deepEqual(await failing.preview('AbC123', '1:2'), { available: false, error: 'Figma respondeu 403' });
});
