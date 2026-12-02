import { accountByName } from '../../core/auth.ts';

export default defineEventHandler(async (event) => {
  const { env, database } = await useHub();
  if (!nameLoginAllowed(event, env)) throw createError({ statusCode: 404, statusMessage: 'Login de desenvolvimento desligado.' });
  const { name } = await readBody<{ name?: string }>(event);
  const account = name ? await accountByName(database.db, name) : undefined;
  if (!account?.active) throw createError({ statusCode: 400, statusMessage: 'Pessoa não cadastrada no hub.' });
  await signIn(event, account, 'dev');
  return { name: account.name };
});
