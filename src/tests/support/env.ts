/**
 * The values behind the suite's `$app/env/private` (swapped in setup.ts). Specs vary
 * configuration with `setEnv`; every test starts again from `.env.test`.
 */

// On globalThis so a re-run of the mock factory reads the same object.
const STATE = Symbol.for('regulars.tests.env');

interface EnvState {
  baseline: Record<string, string>;
  env: Record<string, string>;
}

function state(): EnvState {
  const cache = globalThis as { [STATE]?: EnvState };
  if (!cache[STATE]) {
    const baseline = Object.fromEntries(
      Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] != null),
    );
    cache[STATE] = { baseline, env: { ...baseline } };
  }
  return cache[STATE];
}

/** The current value of a variable; unset reads as '', as `src/env.ts` declares. */
export function readEnv(name: string): string {
  return state().env[name] ?? '';
}

/** Overrides variables for the current test. `''` models an unconfigured variable. */
export function setEnv(values: Record<string, string>): void {
  Object.assign(state().env, values);
}

/** Back to the `.env.test` baseline; setup.ts runs it before every test. */
export function resetEnv(): void {
  const { baseline, env } = state();
  for (const key of Object.keys(env)) delete env[key];
  Object.assign(env, baseline);
}
