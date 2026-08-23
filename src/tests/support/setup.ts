import { beforeEach, vi } from 'vitest';

/**
 * Runs before every spec file, in every worker.
 *
 * Three jobs, and the order between them matters.
 */

// 1. Environment, before anything can read it. `$env/dynamic/private` proxies
//    process.env, and `db/index.ts` throws at import time if DATABASE_URL is
//    missing — so the values have to be in place before the first import of
//    any module under test. Node's own loader, no dotenv dependency; it does
//    not overwrite variables already set, so CI can still inject.
process.loadEnvFile(new URL('../../../.env.test', import.meta.url));

// 2. The env swap. `$env/dynamic/private` is a virtual module, so `vi.stubEnv`
//    cannot reach it; specs that need to vary configuration (an unconfigured
//    provider, an empty notify list) get `setEnv` from ./env instead. The mock
//    lives HERE, once for the whole suite, because the pool runs with
//    `isolate: false`: workers share a module registry, and a per-spec factory
//    would put a different `env` object behind cached modules and leak it into
//    the next file — see ./env.ts. The suite-level beforeEach keeps overrides
//    from outliving their test.
vi.mock('$env/dynamic/private', async () => {
  const { testEnv } = await import('./env');
  return { env: testEnv };
});
beforeEach(async () => {
  const { resetEnv } = await import('./env');
  resetEnv();
});

// 3. The database swap.
//
//    Mocking the *specifier* is what makes this work at all: most server
//    modules import `./db` relatively, not `$lib/server/db`, and a Vite alias
//    on the aliased path would miss every one of them. Vitest mocks by
//    resolved module id, so both spellings land on this factory.
//
//    The factory is async and imports lazily, so a spec that never touches the
//    database never starts Postgres.
vi.mock('$lib/server/db', async () => {
  const { createTestDb } = await import('./db');
  return { db: await createTestDb() };
});
