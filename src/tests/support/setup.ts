import { beforeEach, vi } from 'vitest';

/**
 * Runs before every spec file. The suite shares one module registry per worker
 * (`isolate: false`), so every module swap lives here, once: a `vi.mock` in a spec would mint
 * a second instance the already-loaded app modules never call.
 */

// The environment, before anything reads it.
process.loadEnvFile(new URL('../../../.env.test', import.meta.url));

// The generated `$app/env/private` copies values at import; these getters read `setEnv`'s
// current state instead, because vitest turns a named import into a property read.
vi.mock('$app/env/private', async () => {
  const [{ readEnv }, { variables }] = await Promise.all([
    import('./env.ts'),
    import('../../env.ts'),
  ]);
  const module = {};
  for (const name of Object.keys(variables)) {
    Object.defineProperty(module, name, { enumerable: true, get: () => readEnv(name) });
  }
  return module;
});

// The send primitives; the real ones are reached with `vi.importActual`.
vi.mock(
  '#lib/server/email/send.js',
  async () => (await import('./providers.ts')).providers().email,
);
vi.mock('#lib/server/sms/send.js', async () => (await import('./providers.ts')).providers().sms);

beforeEach(async () => {
  const [{ resetEnv }, { resetBindings }] = await Promise.all([
    import('./env.ts'),
    import('./cloudflare-workers.ts'),
  ]);
  resetEnv();
  resetBindings();
});
