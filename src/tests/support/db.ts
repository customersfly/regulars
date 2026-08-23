import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle, type PgliteDatabase } from 'drizzle-orm/pglite';
import * as schema from '$lib/server/db/schema';

/**
 * The database the suite runs against: real Postgres, in-process.
 *
 * PGlite rather than a mocked driver because nearly everything worth testing
 * here *is* Postgres behaviour — partial unique indexes, `ON CONFLICT` arbiter
 * predicates, the `coalesce(run_id, campaign_id)` bucket, composite foreign
 * keys, CHECK constraints, an UPDATE matching zero rows. A mocked driver can
 * only ever confirm that we called it; it cannot fail the way production
 * failed. See docs/decisions.md, "Tests run on PGlite".
 *
 * The schema comes from the same `drizzle/` folder production migrates, so a
 * migration that would break production breaks the suite first.
 */
export type TestDb = PgliteDatabase<typeof schema>;

// Module scope is not a safe cache: the adapter specs call `vi.resetModules()`,
// which tears this module's scope out from under the workers the suite shares
// (`isolate: false`). A global symbol survives all of it: one PGlite per
// worker, migrated once, shared by every file that worker runs.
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
 * The mocked `db`, typed for PGlite so specs can query it directly.
 *
 * Deliberately imports through `$lib/server/db` rather than calling
 * `createTestDb` — if the mock ever failed to install, every DB-backed spec
 * would talk to a second, empty database and pass for the wrong reason. This
 * way they would talk to Neon and fail loudly instead.
 */
export async function testDb(): Promise<TestDb> {
  const { db } = await import('$lib/server/db');
  return db as unknown as TestDb;
}

/**
 * Empties every table between tests.
 *
 * TRUNCATE rather than a fresh PGlite per file: it is milliseconds against
 * a few hundred, and there is no concurrency to isolate — PGlite is
 * single-connection, so tests cannot interleave. Drizzle's migration journal
 * lives in the `drizzle` schema, not `public`, so this cannot erase it and
 * force a re-migration.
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
