// Whoever administers the hub deactivates an account (it can no longer sign in; its history
// stays) or shares the administration with it.
import { AuthError, listAccounts, updateAccount } from '../../../core/auth.ts';

export default hubHandler(async (event) => {
  const admin = await requireAdmin(event);
  const { database, audit } = await useHub();
  const id = Number(getRouterParam(event, 'id'));
  const body = await readBody<{ active?: boolean; isAdmin?: boolean }>(event);
  const set: { active?: boolean; isAdmin?: boolean } = {};
  if (typeof body?.active === 'boolean') set.active = body.active;
  if (typeof body?.isAdmin === 'boolean') set.isAdmin = body.isAdmin;
  if (!Object.keys(set).length) throw new AuthError(400, 'Nada para alterar.');
  const accounts = await listAccounts(database.db);
  const target = accounts.find((a) => a.id === id);
  if (!target) throw new AuthError(404, 'Conta não encontrada.');
  const after = { ...target, ...set };
  if (!accounts.some((a) => (a.id === id ? after.isAdmin && after.active : a.isAdmin && a.active))) throw new AuthError(409, 'O hub precisa de pelo menos uma conta ativa que o administre.');
  await updateAccount(database.db, id, set);
  await audit({ caller: { name: admin.name }, via: 'ui', action: 'account:update', args: { person: target.name, ...set }, ok: true });
  return { ok: true };
});
