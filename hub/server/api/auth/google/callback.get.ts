import { AuthError, googleProfile, signInWithGoogle } from '../../../core/auth.ts';

export default defineEventHandler(async (event) => {
  const { env, database, audit } = await useHub();
  if (!env.googleLogin) throw createError({ statusCode: 404, statusMessage: 'Login com Google não configurado.' });
  const { code, state } = getQuery(event) as { code?: string; state?: string };
  const expected = takeFlowCookie(event, 'aigile_oauth_state');
  const nonce = takeFlowCookie(event, 'aigile_oauth_nonce') ?? '';
  const invite = takeFlowCookie(event, 'aigile_oauth_invite');
  const current = await sessionAccount(event);
  const back = (notice: string) => {
    setFlowCookie(event, 'aigile_notice', notice);
    return sendRedirect(event, current ? '/conta' : invite ? `/entrar?convite=${encodeURIComponent(invite)}` : '/entrar');
  };
  if (!code || !state || state !== expected) return back('O login expirou. Tente de novo.');

  const tokens = await $fetch<{ id_token?: string }>('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ code, client_id: env.googleClientId, client_secret: env.googleClientSecret, redirect_uri: `${await publicUrl(event)}/api/auth/google/callback`, grant_type: 'authorization_code' }),
  }).catch(() => ({ id_token: undefined }));
  try {
    // The tokens are used once, to learn who the person is, and are not kept.
    const profile = googleProfile(tokens.id_token, { clientId: env.googleClientId, nonce });
    const account = await signInWithGoogle(database.db, profile, { inviteToken: invite, signup: env.signup, allowedDomains: env.allowedDomains, linkTo: current });
    if (current) {
      await audit({ caller: { name: current.name }, via: 'ui', action: 'account:link-google', ok: true });
      return sendRedirect(event, '/conta');
    }
    await signIn(event, account, 'google');
    return sendRedirect(event, '/');
  } catch (err) {
    if (!(err instanceof AuthError)) throw err;
    await audit({ caller: current ? { name: current.name } : undefined, via: 'ui', action: 'login:google', ok: false, result: err.message });
    return back(err.message);
  }
});
