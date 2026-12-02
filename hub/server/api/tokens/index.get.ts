import { listApiTokens } from '../../core/auth.ts';

export default defineEventHandler(async (event) => {
  const person = await requirePerson(event);
  const { database } = await useHub();
  return listApiTokens(database.db, person);
});
