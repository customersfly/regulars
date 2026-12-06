import { sql } from 'drizzle-orm';
import { expect } from 'vitest';
import { test } from '../../tests/support/test.ts';
import { db } from './db/index.ts';
import { consumeRateLimit } from './rate-limit.ts';

test('allows up to the limit in a window, then refuses', async ({ db: _db }) => {
	const results = [];
	for (let i = 0; i < 4; i++) results.push(await consumeRateLimit('signin:ip:x', 3, 60));
	expect(results).toEqual([true, true, true, false]);
	expect(await consumeRateLimit('signin:ip:y', 3, 60), 'keys count apart').toBe(true);
});

test('a new window starts the count again', async ({ db: _db }) => {
	for (let i = 0; i < 2; i++) await consumeRateLimit('k', 2, 60);
	expect(await consumeRateLimit('k', 2, 60)).toBe(false);
	await db().execute(sql`update rate_limit set window_start = now() - interval '61 seconds'`);
	expect(await consumeRateLimit('k', 2, 60)).toBe(true);
});
