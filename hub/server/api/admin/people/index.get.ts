// Every account of the hub, for whoever administers it.
import { eq } from 'drizzle-orm';
import { listAccounts } from '../../../core/auth.ts';
import * as t from '../../../core/schema.ts';

export default defineEventHandler(async (event) => {
  await requireAdmin(event);
  const { database } = await useHub();
  const memberships = await database.db.select({ personId: t.memberships.personId, project: t.projects.name, active: t.memberships.active })
    .from(t.memberships).innerJoin(t.projects, eq(t.projects.id, t.memberships.projectId));
  return (await listAccounts(database.db)).map((a) => ({
    ...a,
    projects: memberships.filter((m) => m.personId === a.id && m.active).map((m) => m.project),
  }));
});
