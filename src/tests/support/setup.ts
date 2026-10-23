import { beforeEach, vi } from 'vitest';
import { Pacer } from '#lib/server/pacer.js';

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

// 2. The env swap. `$app/env/private` is a virtual module `vi.stubEnv` cannot
//    reach; specs vary it with `setEnv` from ./env. Vitest rewrites a named
//    import into a property read on the module, so each export is a getter
//    over `testEnv`: a `setEnv` mid-test reaches code that imported the
//    variable long before. Unset reads as '', as `src/env.ts` declares.
vi.mock('$app/env/private', async () => {
  const [{ testEnv }, { variables }] = await Promise.all([import('./env'), import('../../env')]);
  const module = {};
  for (const name of Object.keys(variables)) {
    Object.defineProperty(module, name, { enumerable: true, get: () => testEnv[name] ?? '' });
  }
  return module;
});
beforeEach(async () => {
  const { resetEnv } = await import('./env');
  resetEnv();
});

// 3. The Worker's bindings. `cloudflare:workers` is aliased to
//    ./cloudflare-workers in vite.config.ts; a spec binds its own buckets
//    with `bindUploads` (./r2) and starts from none.
beforeEach(async () => {
  const { unbindBuckets } = await import('./cloudflare-workers');
  unbindBuckets();
});

// 4. The database swap. Vitest mocks by resolved module id, so relative `./db`
//    imports land on this factory too. The factory imports lazily, so a spec
//    that never touches the database never starts Postgres.
vi.mock('#lib/server/db/index.js', async () => {
  const { createTestDb } = await import('./db');
  return { db: await createTestDb() };
});

// 5. The providers, one spy instance each per worker (./providers). The
//    adapter specs get the real modules with `vi.importActual` and run them
//    against msw.
vi.mock('#lib/server/email/resend.js', async () => (await import('./providers')).emailMock());
vi.mock('#lib/server/sms/twilio.js', async () => (await import('./providers')).smsMock());

// 6. `$app/server`: the remote-function constructors and `getRequestEvent`
//    (./app-server). A remote module's exports become plain functions that
//    `remote()` (./requests) calls inside an event; outside one,
//    `getRequestEvent()` is `undefined`, as Better Auth's cookie plugin expects.
vi.mock('$app/server', async () => import('./app-server'));
