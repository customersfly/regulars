import { PGlite } from '@electric-sql/pglite';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import { drizzle, type PgliteDatabase } from 'drizzle-orm/pglite';
import * as schema from '#lib/server/db/schema.js';

/**
 * The database the suite runs against: real Postgres, in-process, migrated
 * from the same `drizzle/` folder production uses. See docs/decisions.md,
 * "Tests run on PGlite".
 */
export type TestDb = PgliteDatabase<typeof schema> & { $client: PGlite };

// A global symbol, not module scope: the mock factory in setup.ts can be
// re-run, and every run must hand back the same instance.
const INSTANCE = Symbol.for('customersfly.tests.db');

interface Cache {
  [INSTANCE]?: Promise<TestDb>;
}

/** The instance behind the `#lib/server/db` mock. Created on first use. */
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

const IN_USE = Symbol.for('customersfly.tests.dbInUse');

/** Set by the `db` fixture for the length of a test; see `testDb`. */
export function markDbInUse(on: boolean): void {
  (globalThis as { [IN_USE]?: boolean })[IN_USE] = on;
}

/**
 * The mocked `db`, typed for PGlite so specs can query it directly. Imports
 * through `#lib/server/db` rather than `createTestDb`, so a mock that failed
 * to install fails loudly instead of passing against a second empty database.
 *
 * Refuses a test that never asked for the `db` fixture: that fixture is what
 * empties the database and resets the providers, so a test that seeds without
 * it runs against whatever the last test left behind.
 */
export async function testDb(): Promise<TestDb> {
  if (!(globalThis as { [IN_USE]?: boolean })[IN_USE]) {
    throw new Error(
      'This test touches the database without the `db` fixture: import `test` from src/tests/support/test and destructure `db`.'
    );
  }
  const { db } = await import('#lib/server/db/index.js');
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

/**
 * The ledger rows written about one offer, run or guest, oldest first by
 * `createdAt` then id. PGlite's clock has millisecond resolution, so rows
 * written in the same millisecond fall back to id order, which is random: a
 * spec that needs a send order between two rows sorts by what it knows.
 */
export async function messagesFor(about: {
  offerId?: string;
  runId?: string;
  customerId?: string;
  restaurantId?: string;
}) {
  const db = await testDb();
  const conditions = [
    about.offerId && eq(schema.message.offerId, about.offerId),
    about.runId && eq(schema.message.runId, about.runId),
    about.customerId && eq(schema.message.customerId, about.customerId),
    about.restaurantId && eq(schema.message.restaurantId, about.restaurantId)
  ].filter((c): c is Exclude<typeof c, '' | undefined | false> => Boolean(c));
  if (!conditions.length) throw new Error('messagesFor needs something to select by');
  return db
    .select()
    .from(schema.message)
    .where(and(...conditions))
    .orderBy(asc(schema.message.createdAt), asc(schema.message.id));
}

/**
 * Moves one timestamp column of one row `ms` into the past. Backdating is how
 * specs age a row: `rate-limit.ts` and `purgeDemoData` measure against SQL
 * `now()`, which a faked clock cannot move.
 */
export async function rewind<T extends PgTable & { id: PgColumn }>(
  table: T,
  column: PgColumn,
  id: string,
  ms: number
): Promise<void> {
  const db = await testDb();
  // Raw SQL, not `.set()`: that takes the schema's property name (`createdAt`),
  // and a column knows only its SQL name (`created_at`), so `.set` wrote nothing.
  await db.execute(
    sql`update ${table} set ${sql.identifier(column.name)} = ${column} - make_interval(secs => ${ms / 1000}) where ${table.id} = ${id}`
  );
}

/** What the doors write on an offer: the click, the call, the redemption and the gift picked. */
export async function stampsOf(offerId: string) {
  const { clickedAt, calledAt, redeemedAt, chosenItemId } = await findRow(schema.offer, offerId);
  return { clickedAt, calledAt, redeemedAt, chosenItemId };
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
