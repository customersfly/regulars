import { defineConfig } from 'vitest/config';
import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';

// The explicit .ts extension is what Vite's native config loader needs:
// Node resolves this import itself there, and extensionless specifiers fail.
import { ISOLATED_SPECS, TEST_FILE_GLOB } from './src/tests/isolated.ts';

// The adapter imports wrangler, about 0.6s on every vitest start, and a test
// run never builds. Vitest sets VITEST before it loads this file.
const adapter = process.env.VITEST
  ? undefined
  : (await import('@sveltejs/adapter-cloudflare')).default();

/** What both test projects share. */
const NODE_THREADS = {
  environment: 'node',
  // Threads, not the default forks: cheaper to start per worker.
  pool: 'threads',
  // The database mock is lazy, so a pure unit test never starts Postgres, and
  // the one-time migration runs inside whichever `beforeEach` first touches it.
  // The default 10s was close, and a new migration tipped the first spec in a
  // worker into failing at random. Raise this, not the test.
  hookTimeout: 30_000
} as const;

export default defineConfig({
  plugins: [
    tailwindcss(),
    sveltekit({
      compilerOptions: {
        // Force runes mode for the project, except for libraries. Can be removed in svelte 6.
        runes: ({ filename }) =>
          filename.split(/[/\\]/).includes('node_modules') ? undefined : true
      },

      adapter,

      typescript: {
        // The plain-Node files too: the seed writes its rows straight against the schema.
        config: (config) => {
          config.include.push('../drizzle.config.ts', '../scripts/**/*.ts');
        }
      }
    })
  ],
  test: {
    expect: { requireAssertions: true },
    // Vitest uses one worker fewer than the CPUs, which on GitHub's 2-vCPU
    // runner is one: the suite ran serially there. Root level only; projects
    // may not differ.
    maxWorkers: process.env.CI ? '100%' : undefined,
    projects: [
      {
        extends: './vite.config.ts',
        test: {
          name: 'server',
          ...NODE_THREADS,
          // One module registry per worker, not per file: re-importing the
          // server graph for every spec cost ~3x the tests themselves. Safe only
          // while no spec here mocks a suite-shared module or resets modules
          // (docs/decisions.md, "The server vitest project shares one module
          // registry"); a spec that must goes in the `isolated` project.
          isolate: false,
          // setup.ts loads .env.test and swaps the database and environment;
          // server-mocks.ts holds this project's one-instance provider mocks.
          setupFiles: ['./src/tests/support/setup.ts', './src/tests/support/server-mocks.ts'],
          include: [TEST_FILE_GLOB],
          exclude: ISOLATED_SPECS
        }
      },
      {
        extends: './vite.config.ts',
        // The specs that call `vi.resetModules()`, with vitest's default
        // per-file isolation and the real provider adapters (src/tests/isolated.ts).
        test: {
          name: 'isolated',
          ...NODE_THREADS,
          setupFiles: ['./src/tests/support/setup.ts'],
          include: ISOLATED_SPECS
        }
      }
    ]
  }
});
