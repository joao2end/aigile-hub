// Database connection. With DATABASE_URL the hub uses Postgres (postgres-js); without it, an
// embedded Postgres (PGlite) in a local folder, for development and tests. Same SQL in both.
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { drizzle as drizzlePostgres } from 'drizzle-orm/postgres-js';
import { mkdirSync } from 'node:fs';
import postgres from 'postgres';
import { MIGRATIONS } from './migrations.ts';
import * as schema from './schema.ts';

export type Db = ReturnType<typeof drizzlePostgres<typeof schema>>;

export interface Database {
  db: Db;
  /** Runs SQL with several statements (migrations). */
  exec(text: string): Promise<void>;
  close(): Promise<void>;
  kind: 'postgres' | 'pglite';
}

export interface DbOptions {
  url?: string;
  /** Folder for PGlite; 'memory://' keeps everything in memory (tests). */
  dataDir?: string;
  /** Stops at this migration (tests of an upgrade from an older hub). */
  migrateTo?: number;
}

export async function openDatabase({ url, dataDir = './.data/pglite', migrateTo }: DbOptions = {}): Promise<Database> {
  let database: Database;
  if (url) {
    const client = postgres(url, { max: 10, onnotice: () => {} });
    database = {
      db: drizzlePostgres(client, { schema }),
      exec: async (text) => { await client.unsafe(text).simple(); },
      close: () => client.end(),
      kind: 'postgres',
    };
  } else {
    if (!dataDir.startsWith('memory://')) mkdirSync(dataDir, { recursive: true });
    const client = new PGlite(dataDir);
    await client.waitReady;
    database = {
      // Both drivers expose the same query builder; the type is the Postgres one.
      db: drizzlePglite(client, { schema }) as unknown as Db,
      exec: async (text) => { await client.exec(text); },
      close: () => client.close(),
      kind: 'pglite',
    };
  }
  await migrate(database, migrateTo);
  return database;
}

/** Applies the migrations not yet applied, each in its own transaction. */
export async function migrate(database: Database, upTo = Infinity) {
  await database.exec('create table if not exists schema_migrations (version integer primary key, name text not null, applied_at timestamptz not null default now())');
  const rows = await database.db.execute<{ version: number }>(sql`select version from schema_migrations`);
  const done = new Set(rowsOf<{ version: number }>(rows).map((r) => Number(r.version)));
  for (const m of MIGRATIONS) {
    if (done.has(m.version) || m.version > upTo) continue;
    try {
      await database.exec(`begin;\n${m.sql}\ninsert into schema_migrations (version, name) values (${m.version}, '${m.name}');\ncommit;`);
    } catch (err) {
      await database.exec('rollback').catch(() => {});
      throw new Error(`migração ${m.version} (${m.name}) falhou: ${(err as Error).message}`);
    }
  }
}

/** postgres-js returns an array; PGlite returns { rows }. */
export function rowsOf<T>(result: unknown): T[] {
  return (Array.isArray(result) ? result : (result as { rows: T[] }).rows) as T[];
}
