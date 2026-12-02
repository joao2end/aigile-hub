// The hub's public page (server/assets/landing.html): what the hub is and how to install one. It is
// the home for visitors with no session; a signed-in person opening / gets the app as before.
// /guia keeps pointing to it for links made before it moved to the home.
let page: string | undefined;

export default defineEventHandler(async (event) => {
  if (event.method !== 'GET' && event.method !== 'HEAD') return;
  const path = event.path.split('?')[0];
  const guide = path === '/guia' || path === '/guia/';
  // A cookie alone is not a session: an expired or stale one still gets the public page.
  if (!guide && (path !== '/' || (getCookie(event, SESSION_COOKIE) && (await sessionAccount(event))))) return;
  page ??= String(await useStorage('assets:server').getItem('landing.html') ?? '');
  if (!page) return;
  setResponseHeader(event, 'Content-Type', 'text/html; charset=utf-8');
  setResponseHeader(event, 'Cache-Control', 'no-cache');
  return page;
});
