import { sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { consumeRateLimit } from './rate-limit';

/**
 * Doubles as the harness canary: if `.env.test` failed to load, the db mock
 * failed to install, the migrations failed to run against PGlite, or
 * `execute()` stopped returning `.rows`, this file is the first to say so.
 */
describe('consumeRateLimit', () => {
  beforeEach(resetDb);

  it('allows calls up to the limit and refuses the one after', async () => {
    expect(await consumeRateLimit('k', 3, 3600)).toBe(true);
    expect(await consumeRateLimit('k', 3, 3600)).toBe(true);
    expect(await consumeRateLimit('k', 3, 3600)).toBe(true);
    expect(await consumeRateLimit('k', 3, 3600)).toBe(false);
  });

  it('keeps counting once over the limit, so it stays refused', async () => {
    await consumeRateLimit('k', 1, 3600);
    expect(await consumeRateLimit('k', 1, 3600)).toBe(false);
    expect(await consumeRateLimit('k', 1, 3600)).toBe(false);
  });

  it('starts a fresh window once the old one has aged out', async () => {
    await consumeRateLimit('k', 1, 3600);
    expect(await consumeRateLimit('k', 1, 3600)).toBe(false);

    // The window is measured with SQL now(), so a test cannot fake the clock —
    // it rewinds the stored timestamp instead.
    const db = await testDb();
    await db.execute(
      sql`update rate_limit set window_start = now() - interval '2 hours' where key = 'k'`
    );

    expect(await consumeRateLimit('k', 1, 3600)).toBe(true);
    // ...and the count restarted rather than continuing from two.
    expect(await consumeRateLimit('k', 1, 3600)).toBe(false);
  });

  it('does not let one key exhaust another', async () => {
    await consumeRateLimit('a', 1, 3600);
    expect(await consumeRateLimit('a', 1, 3600)).toBe(false);
    expect(await consumeRateLimit('b', 1, 3600)).toBe(true);
  });
});
