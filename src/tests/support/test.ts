import { test as base } from 'vitest';
import type { SessionUser } from '#lib/server/auth.js';
import { useDatabase, type Db } from '#lib/server/db/index.js';
import { emptyDatabase } from './db.ts';
import { providers, resetProviders, type EmailDouble, type SmsDouble } from './providers.ts';
import { makeUser } from './rows.ts';

export interface Fixtures {
  /**
   * The worker's PGlite, emptied, behind `db()` for the length of the test. Asking for it
   * (or any fixture below, which all depend on it) is what makes a database test.
   */
  db: Db;
  /** The `sendEmail` double, cleared: read `email.sendEmail.mock.calls`. */
  email: EmailDouble;
  /** The `sendSms` double, cleared. */
  sms: SmsDouble;
  /** A signed-in administrator, for `asRequest({ user: admin })`. */
  admin: SessionUser;
  /** A signed-in owner with no restaurant yet; grant one with `makeMember`. */
  owner: SessionUser;
}

/** `test` for database specs; pure specs keep vitest's `it`. */
export const test = base.extend<Fixtures>({
  // The empty pattern is vitest's spelling for "depends on nothing".
  // oxlint-disable-next-line no-empty-pattern
  db: async ({}, use) => {
    const database = await emptyDatabase();
    resetProviders();
    useDatabase(database);
    try {
      await use(database);
    } finally {
      useDatabase(undefined);
    }
  },
  email: async ({ db: _db }, use) => use(providers().email),
  sms: async ({ db: _db }, use) => use(providers().sms),
  admin: async ({ db: _db }, use) => use(await makeUser({ role: 'admin', name: 'Ada Admin' })),
  owner: async ({ db: _db }, use) => use(await makeUser({ name: 'Otto Owner' })),
});
