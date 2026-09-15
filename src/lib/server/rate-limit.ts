import { sql } from 'drizzle-orm';
import { db } from './db';

/**
 * Fixed-window rate limiter backed by the rate_limit table, as one atomic
 * upsert (neon-http has no transactions). Returns true if within the limit.
 */
export async function consumeRateLimit(
  key: string,
  limit: number,
  windowSeconds: number
): Promise<boolean> {
  const result = await db.execute<{ count: number }>(sql`
    INSERT INTO rate_limit ("key", "window_start", "count")
    VALUES (${key}, now(), 1)
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE
        WHEN rate_limit."window_start" < now() - make_interval(secs => ${windowSeconds})
        THEN 1 ELSE rate_limit."count" + 1 END,
      "window_start" = CASE
        WHEN rate_limit."window_start" < now() - make_interval(secs => ${windowSeconds})
        THEN now() ELSE rate_limit."window_start" END
    RETURNING "count"
  `);
  return Number(result.rows[0].count) <= limit;
}

/**
 * Gives back one token that was consumed but never spent (no send at all).
 * Never for a send that failed on its merits: the provider was called. Best
 * effort, never throws, not window-aware; a rollover in between is a
 * one-token error in the guest's favour.
 */
export async function refundRateLimit(key: string): Promise<void> {
  try {
    await db.execute(sql`
      UPDATE rate_limit SET "count" = greatest(rate_limit."count" - 1, 0)
      WHERE "key" = ${key}
    `);
  } catch (e) {
    console.error(`rate-limit: refund of ${key} failed: ${e instanceof Error ? e.message : e}`);
  }
}
