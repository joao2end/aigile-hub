import { accountByGithub, AuthError, linkGithub } from '../../../core/auth.ts';

export default defineEventHandler(async (event) => {
  const { env, database, audit } = await useHub();
  if (!env.githubLogin) throw createError({ statusCode: 404, statusMessage: 'Login com GitHub não configurado.' });
  const { code, state } = getQuery(event) as { code?: string; state?: string };
  const expected = takeFlowCookie(event, 'aigile_oauth_state');
  const back = (notice: string, to = '/entrar') => {
    setFlowCookie(event, 'aigile_notice', notice);
    return sendRedirect(event, to);
  };
  if (!code || !state || state !== expected) return back('O login expirou. Tente de novo.');

  const redirectUri = `${await publicUrl(event)}/api/auth/github/callback`;
  const tokenRes = await $fetch<{ access_token?: string }>('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json' },
    body: { client_id: env.githubClientId, client_secret: env.githubClientSecret, code, redirect_uri: redirectUri },
  }).catch(() => ({ access_token: undefined }));
  if (!tokenRes.access_token) return back('O GitHub não confirmou o login.');
  const user = await $fetch<{ login: string }>('https://api.github.com/user', {
    headers: { Authorization: `Bearer ${tokenRes.access_token}`, 'User-Agent': 'aigile-hub', Accept: 'application/vnd.github+json' },
  }).catch(() => undefined);
  // The GitHub token is used once, to learn the login, and is not kept.
  if (!user?.login) return back('O GitHub não confirmou o login.');

  const current = await sessionAccount(event);
  if (current) {
    try {
      await linkGithub(database.db, current, user.login);
    } catch (err) {
      if (err instanceof AuthError) return back(err.message, '/conta');
      throw err;
    }
    await audit({ caller: { name: current.name }, via: 'ui', action: 'account:link-github', args: { login: user.login }, ok: true });
    return sendRedirect(event, '/conta');
  }
  const account = await accountByGithub(database.db, user.login);
  if (!account?.active) {
    await audit({ caller: { name: `github:${user.login}` }, via: 'ui', action: 'login:github', ok: false, result: 'login do GitHub sem conta no hub' });
    return back('Este login do GitHub não está ligado a nenhuma conta do hub. Entre de outra forma e conecte o GitHub na página Conta.');
  }
  await signIn(event, account, 'github');
  return sendRedirect(event, '/');
});
