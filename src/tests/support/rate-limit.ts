import { sql } from 'drizzle-orm';
import { testDb } from './db';

/**
 * The `rate_limit` counters, set and read the way the specs need them. The
 * windows are measured with SQL `now()`, so a spec parks a count rather than
 * moving a clock.
 */

/** Parks `key` above any cap, so the next charge against it is refused. */
export async function exhaustRateLimit(key: string): Promise<void> {
  const db = await testDb();
  await db.execute(sql`
    insert into rate_limit (key, window_start, count) values (${key}, now(), 100000)
    on conflict (key) do update set count = 100000
  `);
}

/** Lifts a parked key, as the next window would. */
export async function clearRateLimit(key: string): Promise<void> {
  const db = await testDb();
  await db.execute(sql`delete from rate_limit where key = ${key}`);
}

/** What `key` has been charged, or null when nothing ever charged it. */
export async function rateLimitCount(key: string): Promise<number | null> {
  return (await rateLimitCounts(key)).get(key) ?? null;
}

/** Every counter whose key starts with `prefix`, by key. */
export async function rateLimitCounts(prefix: string): Promise<Map<string, number>> {
  const db = await testDb();
  const found = await db.execute<{ key: string; count: number }>(
    sql`select key, count from rate_limit where starts_with(key, ${prefix})`
  );
  return new Map(found.rows.map((row) => [row.key, Number(row.count)]));
}
