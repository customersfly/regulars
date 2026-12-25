import { BETTER_AUTH_SECRET } from '$app/env/private';
import { lt, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { rateLimit } from '#lib/server/db/schema.js';

/**
 * Counts one use of `key` in a fixed window and says whether it is still within `limit`.
 * One atomic upsert: the window restarts at the first use after it ends. A refused use still
 * counts, so hammering a closed key keeps it closed until the window passes. With `charge`
 * false it counts nothing and says whether one more use would fit, in the same one statement.
 */
export async function consumeRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
  charge = true,
): Promise<boolean> {
  const uses = charge ? 1 : 0;
  const [row] = await db().execute<{ count: number }>(
    sql`
      insert into rate_limit (key, window_start, count) values (${key}, now(), ${uses})
      on conflict (key) do update set
        count = case when rate_limit.window_start < now() - make_interval(secs => ${windowSeconds})
          then ${uses} else rate_limit.count + ${uses} end,
        window_start = case when rate_limit.window_start < now() - make_interval(secs => ${windowSeconds})
          then now() else rate_limit.window_start end
      returning count
    `,
    'objects',
  );
  return row.count + (1 - uses) <= limit;
}

/**
 * A short digest of an email address or phone number for a key, so the table holds no contact
 * details. Keyed with the deployment's secret, since phone numbers are few enough to guess
 * through a bare hash. 64 bits: a collision only shares a limit.
 */
export async function contactKey(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${BETTER_AUTH_SECRET}:${value}`),
  );
  return Array.from(new Uint8Array(digest, 0, 8), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

/** Deletes windows older than two days (the longest is one), returning how many went. */
export async function sweepRateLimits(now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - 2 * 86_400_000);
  const swept = await db()
    .delete(rateLimit)
    .where(lt(rateLimit.windowStart, cutoff))
    .returning({ key: rateLimit.key });
  return swept.length;
}
