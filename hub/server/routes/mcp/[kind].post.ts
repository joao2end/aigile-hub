export default defineEventHandler((event) => {
  const kind = getRouterParam(event, 'kind') ?? '';
  if (!/^[a-z]+$/.test(kind)) throw createError({ statusCode: 404, statusMessage: 'Servidor desconhecido.' });
  return handleMcp(event, kind);
});
