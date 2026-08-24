/**
 * The one `$env/dynamic/private` the whole suite sees.
 *
 * setup.ts installs `testEnv` as that module's `env` for every spec file, and
 * having exactly one factory is what makes `isolate: false` safe for the
 * `server` project: its workers share a module registry, so a server module
 * evaluated during one file keeps its captured `env` reference through every
 * file after it. As long as that reference is this object, a later file sees
 * the right values; a second `vi.mock('$env/dynamic/private', …)` in any spec
 * would put a *different* object behind modules cached while that spec ran,
 * and leak it into whichever file the worker picks up next. That is not
 * hypothetical — it is how job-health.spec's private mock broke lead.spec
 * under shuffled order.
 *
 * So: specs never re-mock the module. They vary configuration by mutating
 * this object through `setEnv`, and a suite-level `beforeEach` in setup.ts
 * restores the baseline before every test, so no spec ever inherits
 * another's overrides.
 *
 * The state lives behind a global symbol, same as the PGlite instance in
 * ./db.ts, because the `isolated` project's specs call `vi.resetModules()` —
 * which discards this module instance while the re-run mock factory imports a
 * fresh one. Module scope would hand the factory a different object than the
 * one the spec is mutating; the global survives every reset.
 *
 * The baseline is `process.env` as .env.test (plus anything CI injected) left
 * it, snapshotted on first use — setup.ts loads .env.test before any spec
 * module, so the snapshot always happens after the values are in place.
 */
const STATE = Symbol.for('customersfly.tests.env');

interface EnvState {
  baseline: Record<string, string>;
  env: Record<string, string>;
}

function state(): EnvState {
  const cache = globalThis as { [STATE]?: EnvState };
  if (!cache[STATE]) {
    const baseline: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) {
      if (value !== undefined) baseline[key] = value;
    }
    cache[STATE] = { baseline, env: { ...baseline } };
  }
  return cache[STATE];
}

export const testEnv: Record<string, string> = state().env;

/**
 * Override variables for the current test. Set a variable to `''` to model it
 * being unconfigured — that is also what the real code paths treat as absent.
 */
export function setEnv(over: Record<string, string>): void {
  Object.assign(state().env, over);
}

/** Back to the .env.test baseline. Runs before every test via setup.ts. */
export function resetEnv(): void {
  const { baseline, env } = state();
  for (const key of Object.keys(env)) delete env[key];
  Object.assign(env, baseline);
}
