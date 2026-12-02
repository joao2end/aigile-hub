// Sign-in with GitHub (OAuth web flow). Only the login is read (scope read:user); the hub never
// asks GitHub for write access. Opened by someone already signed in, it connects that GitHub login
// to their account.
import { randomBytes } from 'node:crypto';

export default defineEventHandler(async (event) => {
  const { env } = await useHub();
  if (!env.githubLogin) throw createError({ statusCode: 404, statusMessage: 'Login com GitHub não configurado.' });
  const state = randomBytes(16).toString('hex');
  setFlowCookie(event, 'aigile_oauth_state', state);
  const url = new URL('https://github.com/login/oauth/authorize');
  url.searchParams.set('client_id', env.githubClientId);
  url.searchParams.set('redirect_uri', `${await publicUrl(event)}/api/auth/github/callback`);
  url.searchParams.set('scope', 'read:user');
  url.searchParams.set('state', state);
  url.searchParams.set('allow_signup', 'false');
  return sendRedirect(event, url.toString());
});
