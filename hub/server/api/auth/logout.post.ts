import { revokeSession } from '../../core/auth.ts';

export default defineEventHandler(async (event) => {
  const { database } = await useHub();
  await revokeSession(database.db, getCookie(event, SESSION_COOKIE));
  deleteCookie(event, SESSION_COOKIE, { path: '/' });
  return { ok: true };
});
