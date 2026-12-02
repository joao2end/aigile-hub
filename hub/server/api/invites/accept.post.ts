// Someone who already has an account opens an invitation link: the account joins the project.
import { eq } from 'drizzle-orm';
import { acceptInvite, AuthError, linkByToken } from '../../core/auth.ts';
import * as t from '../../core/schema.ts';

export default hubHandler(async (event) => {
  const account = await requireAccount(event);
  const { database, audit } = await useHub();
  const { token } = await readBody<{ token?: string }>(event);
  const invite = await linkByToken(database.db, token, 'invite');
  if (!invite) throw new AuthError(410, 'Este convite não vale mais: já foi usado ou passou do prazo.');
  await acceptInvite(database.db, invite, account);
  const [project] = await database.db.select().from(t.projects).where(eq(t.projects.id, invite.projectId!));
  await audit({ caller: { name: account.name, role: invite.role! }, via: 'ui', action: 'project:join', ok: true, projectId: invite.projectId });
  return { project: project!.slug, role: invite.role };
});
