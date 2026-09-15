import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle, type PgliteDatabase } from 'drizzle-orm/pglite';
import * as schema from '$lib/server/db/schema';

/**
 * The database the suite runs against: real Postgres, in-process, migrated
 * from the same `drizzle/` folder production uses. See docs/decisions.md,
 * "Tests run on PGlite".
 */
export type TestDb = PgliteDatabase<typeof schema>;

// A global symbol, not module scope: `vi.resetModules()` in the adapter specs
// would tear a module-scoped cache out from under the shared workers.
const INSTANCE = Symbol.for('customersfly.tests.db');

interface Cache {
  [INSTANCE]?: Promise<TestDb>;
}

/** The instance behind the `$lib/server/db` mock. Created on first use. */
export function createTestDb(): Promise<TestDb> {
  const cache = globalThis as Cache;
  cache[INSTANCE] ??= (async () => {
    const db = drizzle(new PGlite(), { schema });
    const { migrate } = await import('drizzle-orm/pglite/migrator');
    await migrate(db, { migrationsFolder: 'drizzle' });
    return db;
  })();
  return cache[INSTANCE];
}

/**
 * The mocked `db`, typed for PGlite so specs can query it directly. Imports
 * through `$lib/server/db` rather than `createTestDb`, so a mock that failed
 * to install fails loudly instead of passing against a second empty database.
 */
export async function testDb(): Promise<TestDb> {
  const { db } = await import('$lib/server/db');
  return db as unknown as TestDb;
}

/**
 * Empties every table between tests. Drizzle's migration journal lives in the
 * `drizzle` schema, not `public`, so this cannot erase it.
 */
export async function resetDb(): Promise<void> {
  const db = await testDb();
  const found = await db.execute<{ tablename: string }>(
    sql`select tablename from pg_tables where schemaname = 'public'`
  );
  const tables = found.rows.map((row) => `"${row.tablename}"`).join(', ');
  if (tables) {
    await db.execute(sql.raw(`truncate table ${tables} restart identity cascade`));
  }
}
