// A new password through a one-time link made by whoever administers the hub (the hub sends no
// e-mail). Using the link ends every session of the account and starts this one.
import { resetPassword } from '../../core/auth.ts';

export default hubHandler(async (event) => {
  const { database, audit } = await useHub();
  const body = await readBody<{ token?: string; password?: string }>(event);
  const account = await resetPassword(database.db, String(body?.token ?? ''), String(body?.password ?? ''));
  await audit({ caller: { name: account.name }, via: 'ui', action: 'account:reset', ok: true });
  await signIn(event, { ...account, hasPassword: true }, 'password');
  return { name: account.name };
});
