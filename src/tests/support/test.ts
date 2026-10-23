import { test as base } from 'vitest';
import type { user } from '#lib/server/db/schema.js';
import { markDbInUse, resetDb, testDb, type TestDb } from './db';
import { forgetDemoRestaurant } from '#lib/server/demo.js';
import { emailSpy, resetProviders, smsSpy } from './providers';
import { makeUser } from './seed';

type User = typeof user.$inferSelect;

export interface Fixtures {
  /**
   * The migrated PGlite, emptied before this test, with the provider spies
   * reset. Asking for it is what makes a test a database test: a spec that
   * never does never starts Postgres. The seed builders and `testDb()` reach
   * the same instance, so a test that seeds must ask for `db` even when it
   * never queries it directly.
   */
  db: TestDb;
  /**
   * The mocked email adapter, reset: `email.sendEmail.mock.calls`, or program a
   * throttle. Depends on `db` (so does every fixture below): asking for any of
   * them makes the test a database test.
   */
  email: Awaited<ReturnType<typeof emailSpy>>;
  /** The mocked SMS adapter, reset. */
  sms: Awaited<ReturnType<typeof smsSpy>>;
  /** A signed-in CustomersFly administrator. */
  admin: User;
  /** A signed-in owner with no restaurant yet; grant one with `makeMember`. */
  owner: User;
}

/**
 * `test` for the database specs. Each fixture is built only for a test that
 * destructures it, so `test('x', async ({ db, email }) => ...)` reads as the
 * test's needs. Pure specs keep vitest's own `it`.
 */
export const test = base.extend<Fixtures>({
  // The empty pattern is vitest's spelling for "depends on nothing".
  // eslint-disable-next-line no-empty-pattern
  db: async ({}, use) => {
    markDbInUse(true);
    try {
      await resetDb();
      await resetProviders();
      // The demo memo would otherwise point at a row this reset just deleted.
      forgetDemoRestaurant();
      await use(await testDb());
    } finally {
      markDbInUse(false);
    }
  },
  email: async ({ db: _db }, use) => {
    await use(await emailSpy());
  },
  sms: async ({ db: _db }, use) => {
    await use(await smsSpy());
  },
  admin: async ({ db: _db }, use) => {
    await use(await makeUser({ role: 'admin' }));
  },
  owner: async ({ db: _db }, use) => {
    await use(await makeUser());
  }
});
