import { beforeEach, vi } from 'vitest';
import { Pacer } from '$lib/server/pacer';

/**
 * Runs before every spec file, in every worker. The suite runs with
 * `isolate: false` (one module registry per worker), so every module swap
 * lives here, once: a per-file `vi.mock` would mint an instance the cached app
 * modules never call. Specs vary the environment with `setEnv`, program the
 * providers through the spies in ./providers, and reach a real adapter with
 * `vi.importActual`. See docs/decisions.md, "The suite shares one module
 * registry per worker".
 */

// 0. No spec sleeps for a real provider gap. `pacer.ts` imports nothing, so
//    this loads no server module. `virtuallyPaced` (./pacing) moves a faked
//    clock through the same hook for the deadline tests.
Pacer.sleep = async () => {};

// 1. Environment, before anything can read it: `db/index.ts` throws at import
//    time if DATABASE_URL is missing. Does not overwrite variables already set.
process.loadEnvFile(new URL('../../../.env.test', import.meta.url));

// 2. The env swap. `$env/dynamic/private` is a virtual module `vi.stubEnv`
//    cannot reach; specs vary it with `setEnv` from ./env.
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

// 4. The providers, one spy instance each per worker (./providers). The
//    adapter specs get the real modules with `vi.importActual` and run them
//    against msw.
vi.mock('$lib/server/email/resend', async () => (await import('./providers')).emailMock());
vi.mock('$lib/server/sms/twilio', async () => (await import('./providers')).smsMock());
vi.mock('$app/server', () => ({ getRequestEvent: () => undefined }));
