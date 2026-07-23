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
