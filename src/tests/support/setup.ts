import { vi } from 'vitest';

/**
 * Runs before every spec file, in every worker.
 *
 * Two jobs, and the order between them matters.
 */

// 1. Environment, before anything can read it. `$env/dynamic/private` proxies
//    process.env, and `db/index.ts` throws at import time if DATABASE_URL is
//    missing — so the values have to be in place before the first import of
//    any module under test. Node's own loader, no dotenv dependency; it does
//    not overwrite variables already set, so CI can still inject.
process.loadEnvFile(new URL('../../../.env.test', import.meta.url));

// 2. The database swap.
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
