// The audit of the open project: every tool call and webhook, accepted or refused, and the
// sign-ins of its people, newest first.
import { and, desc, eq, inArray, isNull, like, lt, or, type SQL } from 'drizzle-orm';
import * as t from '../core/schema.ts';

export default defineEventHandler(async (event) => {
  const person = await requireTeam(event);
  const { database } = await useHub();
  const q = getQuery(event) as { before?: string; via?: string; refused?: string; limit?: string };
  const limit = Math.min(Number(q.limit) || 100, 500);
  const names = (await person.hub.people()).map((p) => p.name);
  const where: SQL[] = [or(
    eq(t.audit.projectId, person.project.id),
    and(isNull(t.audit.projectId), inArray(t.audit.person, names.length ? names : ['']), like(t.audit.action, 'login:%')),
  )!];
  if (q.before) where.push(lt(t.audit.seq, Number(q.before)));
  if (q.via) where.push(eq(t.audit.via, q.via));
  if (q.refused === '1') where.push(eq(t.audit.ok, false));
  return database.db.select().from(t.audit).where(and(...where)).orderBy(desc(t.audit.seq)).limit(limit);
});
