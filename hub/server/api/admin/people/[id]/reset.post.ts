// A one-time link for someone who forgot the password. The hub sends no e-mail: whoever
// administers it hands the link over. It is shown once and works for 24 hours.
import { accountById, AuthError, createReset, RESET_HOURS } from '../../../../core/auth.ts';

export default hubHandler(async (event) => {
  const admin = await requireAdmin(event);
  const { database, audit } = await useHub();
  const target = await accountById(database.db, Number(getRouterParam(event, 'id')));
  if (!target?.active) throw new AuthError(404, 'Conta não encontrada ou desativada.');
  if (!target.email) throw new AuthError(400, 'Esta conta não tem e-mail, então não entra com senha.');
  const reset = await createReset(database.db, target.id, admin.name);
  await audit({ caller: { name: admin.name }, via: 'ui', action: 'account:reset-link', args: { person: target.name }, ok: true });
  return { link: `${await publicUrl(event)}/entrar?redefinir=${reset.token}`, expiresAt: reset.expiresAt, hours: RESET_HOURS };
});
