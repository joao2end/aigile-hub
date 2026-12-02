import { revokeApiToken } from '../../core/auth.ts';

export default defineEventHandler(async (event) => {
  const person = await requirePerson(event);
  const id = Number(getRouterParam(event, 'id'));
  const { database } = await useHub();
  const ok = await revokeApiToken(database.db, person, id);
  await person.hub.audit({ caller: person.caller, via: 'ui', action: 'token:revoke', args: { id }, ok });
  if (!ok) throw createError({ statusCode: 404, statusMessage: 'Token não encontrado ou já revogado.' });
  return { ok };
});
