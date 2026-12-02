import { AuthError, normalizeEmail, signInWithPassword } from '../../core/auth.ts';

export default hubHandler(async (event) => {
  const { database, audit } = await useHub();
  const body = await readBody<{ email?: string; password?: string }>(event);
  const email = normalizeEmail(body?.email);
  try {
    const account = await signInWithPassword(database.db, email, String(body?.password ?? ''), getRequestIP(event, { xForwardedFor: true }) ?? '');
    await signIn(event, account, 'password');
    return { name: account.name };
  } catch (err) {
    if (err instanceof AuthError) await audit({ caller: { name: email.slice(0, 200) }, via: 'ui', action: 'login:password', ok: false, result: err.message });
    throw err;
  }
});
