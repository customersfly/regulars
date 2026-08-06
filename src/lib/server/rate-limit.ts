import { sql } from 'drizzle-orm';
import { db } from './db';

/**
 * Fixed-window rate limiter backed by the rate_limit table. A single atomic
 * upsert (neon-http has no interactive transactions): the window resets when
 * expired, otherwise the counter increments. Returns true if the call is
 * within the limit.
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
 * Gives back one token that was consumed but never spent.
 *
 * The one legitimate shape: a consume followed by *no send at all* — the
 * partner key in a two-key budget refused, the claim lost its race, the
 * pre-send re-check said no. A counter that only ever increments turns each of
 * those into a phantom send, and enough of them lock a key out of a window it
 * never actually spent (a restaurant's own cap inflated by another key's
 * refusals was the concrete case). Never for a send that failed on its merits:
 * the provider was called, the work happened, the token is spent.
 *
 * Best-effort, never throws, and deliberately not window-aware: it runs
 * milliseconds after its consume, so a window rolling over in between is a
 * one-token error in the guest's favour — the cheap direction to be wrong in.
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
