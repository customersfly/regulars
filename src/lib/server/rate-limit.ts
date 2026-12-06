import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';

/**
 * Counts one use of `key` in a fixed window and says whether it is still within `limit`.
 * One atomic upsert: the window restarts at the first use after it ends. A refused use still
 * counts, so hammering a closed key keeps it closed until the window passes.
 */
export async function consumeRateLimit(
	key: string,
	limit: number,
	windowSeconds: number
): Promise<boolean> {
	const [row] = await db().execute<{ count: number }>(
		sql`
			insert into rate_limit (key, window_start, count) values (${key}, now(), 1)
			on conflict (key) do update set
				count = case when rate_limit.window_start < now() - make_interval(secs => ${windowSeconds})
					then 1 else rate_limit.count + 1 end,
				window_start = case when rate_limit.window_start < now() - make_interval(secs => ${windowSeconds})
					then now() else rate_limit.window_start end
			returning count
		`,
		'objects'
	);
	return row.count <= limit;
}
