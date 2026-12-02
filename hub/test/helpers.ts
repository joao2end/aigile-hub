import { fileURLToPath } from 'node:url';
import { loadPlaybooks } from 'aigile-kit/hub/lib/playbooks.mjs';
import { syncPeople } from '../server/core/auth.ts';
import { openDatabase } from '../server/core/db.ts';
import { Hub, type HubProject } from '../server/core/hub.ts';
import { createProject } from '../server/core/projects.ts';

export const kit = (path: string) => fileURLToPath(new URL(`../../kit/hub/${path}`, import.meta.url));

export const EXAMPLES = [
  'Dado um pedido pago de R$ 80,50, quando o cliente cancela em até 7 dias, então recebe R$ 80,50 de volta',
  'Dado um pedido já enviado, quando o cliente tenta cancelar, então vê a mensagem "pedido já enviado"',
];

/** A hub with one project on an in-memory database, with a clock the test moves. */
export async function testHub() {
  const database = await openDatabase({ dataDir: 'memory://' });
  const clock = { now: new Date('2026-11-23T09:00:00Z') };
  const project = await createProject(database.db, { name: 'Teste', repositories: [{ id: 'app', github: 'acme/app' }] });
  await syncPeople(database.db, project.id, [
    { name: 'Aline', role: 'team', github: 'aline-gh' },
    { name: 'Bruno', role: 'team' },
    { name: 'Marta', role: 'client' },
  ]);
  const playbooks = loadPlaybooks(kit('playbooks'));
  const hubFor = (p: HubProject) => new Hub({ database, project: p, playbooks, now: () => new Date(clock.now) });
  return { database, project, hub: hubFor(project), hubFor, db: database.db, day: (iso: string) => { clock.now = new Date(iso); } };
}

export const ALINE = { name: 'Aline', role: 'team' as const };
export const BRUNO = { name: 'Bruno', role: 'team' as const };
export const MARTA = { name: 'Marta', role: 'client' as const };
