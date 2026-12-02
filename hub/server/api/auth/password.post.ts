// The signed-in person changes (or, on an account that came from Google, sets) the password.
// Other sessions of the account end; this one stays.
import { changePassword } from '../../core/auth.ts';

export default hubHandler(async (event) => {
  const account = await requireAccount(event);
  const { database, audit } = await useHub();
  const body = await readBody<{ current?: string; next?: string }>(event);
  await changePassword(database.db, account, body?.current, String(body?.next ?? ''), getCookie(event, SESSION_COOKIE));
  await audit({ caller: { name: account.name }, via: 'ui', action: 'account:password', ok: true });
  return { ok: true };
});
