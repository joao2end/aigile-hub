// A page on another site must not act with someone's cookie: requests that change something must
// come from the hub's own origin (or an allowed one). AI assistants and GitHub send no Origin
// header; they carry a token or a signature.
export default defineEventHandler(async (event) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(event.method)) return;
  const origin = getRequestHeader(event, 'origin');
  if (!origin) return;
  const host = getRequestHost(event, { xForwardedHost: true });
  if (URL.canParse(origin) && new URL(origin).host === host) return;
  const { env } = await useHub();
  if (!env.allowedOrigins.includes(origin)) throw createError({ statusCode: 403, statusMessage: 'Origem não permitida.' });
});
