/**
 * The one environment the whole suite sees. setup.ts serves `$app/env/private`
 * from `testEnv`, one getter per variable; specs never re-mock it (the suite shares
 * a module registry, so a second mock leaks into the next file) and vary
 * configuration through `setEnv` instead. The state lives behind a global
 * symbol so a re-run of the mock factory hands back the same object.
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
