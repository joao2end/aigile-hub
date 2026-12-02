// Cancels an invitation nobody used yet: its link stops working.
import { revokeInvite } from '../../../../core/auth.ts';

export default defineEventHandler(async (event) => {
  const { account, project } = await requireManager(event, getRouterParam(event, 'slug') ?? '');
  const { database, audit } = await useHub();
  const id = Number(getRouterParam(event, 'id'));
  const ok = await revokeInvite(database.db, project.id, id);
  await audit({ caller: { name: account.name }, via: 'ui', action: 'project:invite-cancel', args: { id }, ok, projectId: project.id });
  if (!ok) throw createError({ statusCode: 404, statusMessage: 'Convite não encontrado ou já usado.' });
  return { ok };
});
