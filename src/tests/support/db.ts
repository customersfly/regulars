import { PGlite } from '@electric-sql/pglite';
import { eq, sql } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import { drizzle, type PgliteDatabase } from 'drizzle-orm/pglite';
import * as schema from '$lib/server/db/schema';

/**
 * The database the suite runs against: real Postgres, in-process, migrated
 * from the same `drizzle/` folder production uses. See docs/decisions.md,
 * "Tests run on PGlite".
 */
type TestDb = PgliteDatabase<typeof schema> & { $client: PGlite };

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

/** One row by its `id`, as the code under test left it. */
export async function findRow<T extends PgTable & { id: PgColumn }>(
  table: T,
  id: string
): Promise<T['$inferSelect']> {
  const db = await testDb();
  // Widened for drizzle, which cannot check a generic table's selection.
  const [row] = await db
    .select()
    .from(table as PgTable)
    .where(eq(table.id, id));
  return row as T['$inferSelect'];
}

/** What the doors write on an offer: the click, the redemption and the gift picked. */
export async function stampsOf(offerId: string) {
  const { clickedAt, redeemedAt, chosenItemId } = await findRow(schema.offer, offerId);
  return { clickedAt, redeemedAt, chosenItemId };
}

const RESET_SCRIPT = Symbol.for('customersfly.tests.reset');

interface ResetCache {
  [RESET_SCRIPT]?: Promise<string>;
}

/**
 * Empties every table between tests. Drizzle's migration journal lives in the
 * `drizzle` schema, not `public`, so this cannot erase it.
 *
 * A DELETE per table with foreign-key triggers off, not a TRUNCATE: TRUNCATE
 * rewrites the catalogue for every table, about 16ms even when all are empty,
 * and this runs about a thousand times a run. The DELETEs take under 1ms. The
 * schema has no sequences, so there is no identity to restart. See
 * docs/decisions.md, "Tests reset the database with DELETE".
 */
export async function resetDb(): Promise<void> {
  const db = await testDb();
  const cache = globalThis as ResetCache;
  cache[RESET_SCRIPT] ??= (async () => {
    const found = await db.execute<{ tablename: string }>(
      sql`select tablename from pg_tables where schemaname = 'public'`
    );
    const deletes = found.rows.map((row) => `delete from "${row.tablename}";`);
    return [
      'set session_replication_role = replica;',
      ...deletes,
      'set session_replication_role = origin;'
    ].join('\n');
  })();
  await db.$client.exec(await cache[RESET_SCRIPT]);
}
