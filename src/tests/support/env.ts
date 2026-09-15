/**
 * The one `$env/dynamic/private` the whole suite sees. setup.ts installs
 * `testEnv` as that module's `env`; specs never re-mock it (the `server`
 * project shares a module registry, so a second mock leaks into the next
 * file) and vary configuration through `setEnv` instead. The state lives
 * behind a global symbol because `vi.resetModules()` in the `isolated`
 * project would otherwise hand the mock factory a different object.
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

/** Override variables for the current test. `''` models a variable being unconfigured. */
export function setEnv(over: Record<string, string>): void {
  Object.assign(state().env, over);
}

/** Back to the .env.test baseline. Runs before every test via setup.ts. */
export function resetEnv(): void {
  const { baseline, env } = state();
  for (const key of Object.keys(env)) delete env[key];
  Object.assign(env, baseline);
}
