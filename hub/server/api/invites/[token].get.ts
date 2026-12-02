// What a one-time link is for, so the sign-in page can say it before the person fills anything in.
// Knowing the link is the only way to read this.
import { eq } from 'drizzle-orm';
import { accountById, functionOf, linkByToken } from '../../core/auth.ts';
import * as t from '../../core/schema.ts';

export default defineEventHandler(async (event) => {
  const token = getRouterParam(event, 'token') ?? '';
  const { database } = await useHub();
  const gone = () => createError({ statusCode: 410, statusMessage: 'Este link não vale mais: já foi usado ou passou do prazo. Peça outro a quem enviou.' });
  if (token.startsWith('senha_')) {
    const link = await linkByToken(database.db, token, 'reset');
    const account = link?.personId ? await accountById(database.db, link.personId) : undefined;
    if (!account) throw gone();
    return { kind: 'reset' as const, name: account.name, email: account.email };
  }
  const invite = await linkByToken(database.db, token, 'invite');
  const [project] = invite?.projectId ? await database.db.select().from(t.projects).where(eq(t.projects.id, invite.projectId)) : [];
  if (!invite || !project || project.archivedAt) throw gone();
  return { kind: 'invite' as const, project: project.name, role: invite.role!, function: functionOf({ role: invite.role!, function: invite.function }), email: invite.email, by: invite.createdBy };
});
