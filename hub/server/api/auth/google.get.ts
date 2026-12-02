// Sign-in with Google (OpenID Connect, authorization code flow). The hub asks only for the
// person's identity: openid, email and profile. ?convite=<token> carries an invitation through the
// round trip; opened by someone already signed in, the flow connects Google to their account.
import { randomBytes } from 'node:crypto';

export default defineEventHandler(async (event) => {
  const { env } = await useHub();
  if (!env.googleLogin) throw createError({ statusCode: 404, statusMessage: 'Login com Google não configurado.' });
  const state = randomBytes(16).toString('hex');
  const nonce = randomBytes(16).toString('hex');
  setFlowCookie(event, 'aigile_oauth_state', state);
  setFlowCookie(event, 'aigile_oauth_nonce', nonce);
  const invite = String(getQuery(event).convite ?? '');
  if (invite) setFlowCookie(event, 'aigile_oauth_invite', invite);
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', env.googleClientId);
  url.searchParams.set('redirect_uri', `${await publicUrl(event)}/api/auth/google/callback`);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid email profile');
  url.searchParams.set('state', state);
  url.searchParams.set('nonce', nonce);
  url.searchParams.set('prompt', 'select_account');
  // With one accepted domain, Google offers only accounts of that Workspace (the hub checks again on return).
  if (env.allowedDomains.length === 1 && env.signup !== 'open') url.searchParams.set('hd', env.allowedDomains[0]!);
  return sendRedirect(event, url.toString());
});
