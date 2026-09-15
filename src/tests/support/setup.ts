import { beforeEach, vi } from 'vitest';

/** Runs before every spec file, in every worker. The order of the three jobs matters. */

// 1. Environment, before anything can read it: `db/index.ts` throws at import
//    time if DATABASE_URL is missing. Does not overwrite variables already set.
process.loadEnvFile(new URL('../../../.env.test', import.meta.url));

// 2. The env swap. `$env/dynamic/private` is a virtual module `vi.stubEnv`
//    cannot reach; specs vary it with `setEnv` from ./env. Mocked here, once,
//    because workers share a module registry under `isolate: false`.
vi.mock('$env/dynamic/private', async () => {
  const { testEnv } = await import('./env');
  return { env: testEnv };
});
beforeEach(async () => {
  const { resetEnv } = await import('./env');
  resetEnv();
});

// 3. The database swap. Vitest mocks by resolved module id, so relative `./db`
//    imports land on this factory too. The factory imports lazily, so a spec
//    that never touches the database never starts Postgres.
vi.mock('$lib/server/db', async () => {
  const { createTestDb } = await import('./db');
  return { db: await createTestDb() };
});
