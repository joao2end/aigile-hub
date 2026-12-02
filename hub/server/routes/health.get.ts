import { sql } from 'drizzle-orm';

export default defineEventHandler(async () => {
  const { database } = await useHub();
  await database.db.execute(sql`select 1`);
  return 'ok';
});
