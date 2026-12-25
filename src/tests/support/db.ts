import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import type { Db } from '#lib/server/db/index.js';

/**
 * The suite's database: real Postgres in-process, one per worker, migrated from the same
 * `drizzle/` folder production uses.
 */

const INSTANCE = Symbol.for('regulars.tests.db');

interface TestDatabase {
  db: Db;
  client: PGlite;
  reset: string;
}

function instance(): Promise<TestDatabase> {
  const cache = globalThis as { [INSTANCE]?: Promise<TestDatabase> };
  cache[INSTANCE] ??= (async () => {
    const client = new PGlite();
    const db = drizzle({ client });
    await migrate(db, { migrationsFolder: 'drizzle' });
    const tables = await db.execute<{ name: string }>(
      sql`select tablename as name from pg_tables where schemaname = 'public'`,
      'objects',
    );
    // DELETE with foreign-key triggers off: far quicker than TRUNCATE for many small tests.
    const reset = [
      'set session_replication_role = replica;',
      ...tables.map(({ name }) => `delete from "${name}";`),
      'set session_replication_role = origin;',
    ].join('\n');
    return { db: db as unknown as Db, client, reset };
  })();
  return cache[INSTANCE];
}

/** The worker's database, emptied. */
export async function emptyDatabase(): Promise<Db> {
  const { db, client, reset } = await instance();
  await client.exec(reset);
  return db;
}
