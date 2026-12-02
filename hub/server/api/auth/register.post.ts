// A new account with e-mail and password. By default it needs an invitation link, which also puts
// the account in the project it was made for.
import { register } from '../../core/auth.ts';

export default hubHandler(async (event) => {
  const { env, database, audit } = await useHub();
  const body = await readBody<{ name?: string; email?: string; password?: string; invite?: string }>(event);
  const account = await register(database.db, { name: String(body?.name ?? ''), email: String(body?.email ?? ''), password: String(body?.password ?? ''), inviteToken: body?.invite || undefined }, { signup: env.signup });
  await audit({ caller: { name: account.name }, via: 'ui', action: 'account:create', args: { invited: Boolean(body?.invite) }, ok: true });
  await signIn(event, account, 'password');
  return { name: account.name };
});
