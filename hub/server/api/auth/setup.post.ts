// The first account of a new hub. Whoever creates it administers the hub: registers projects and
// invites people. With AIGILE_SETUP_TOKEN set, the form also asks for that value, so a hub open to
// the internet is not claimed by whoever finds it first.
import { timingSafeEqual } from 'node:crypto';
import { setupAdmin, sha256 } from '../../core/auth.ts';

export default hubHandler(async (event) => {
  const { env, database, audit } = await useHub();
  const body = await readBody<{ name?: string; email?: string; password?: string; setupToken?: string }>(event);
  if (env.setupToken && !timingSafeEqual(Buffer.from(sha256(String(body?.setupToken ?? ''))), Buffer.from(sha256(env.setupToken)))) {
    await audit({ via: 'ui', action: 'setup', ok: false, result: 'código de instalação incorreto' });
    throw createError({ statusCode: 403, statusMessage: 'Código de instalação incorreto. É o valor de AIGILE_SETUP_TOKEN no servidor.' });
  }
  const account = await setupAdmin(database.db, { name: String(body?.name ?? ''), email: String(body?.email ?? ''), password: String(body?.password ?? '') });
  await audit({ caller: { name: account.name }, via: 'ui', action: 'setup', ok: true });
  await signIn(event, account, 'password');
  return { name: account.name };
});
