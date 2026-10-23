import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';
import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';

// The explicit .ts extension is what Vite's native config loader needs:
// Node resolves this import itself there, and extensionless specifiers fail.
import { TEST_FILE_GLOB } from './src/tests/files.ts';

const testing = Boolean(process.env.VITEST);

// The adapter imports wrangler, about 0.6s on every vitest start, and a test
// run never builds. Vitest sets VITEST before it loads this file.
const adapter = testing ? undefined : (await import('@sveltejs/adapter-cloudflare')).default();

export default defineConfig({
  plugins: [
    tailwindcss(),
    sveltekit({
      compilerOptions: {
        // Force runes mode for the project, except for libraries. Can be removed in svelte 6.
        runes: ({ filename }) =>
          filename.split(/[/\\]/).includes('node_modules') ? undefined : true,
        // `await` in components, which remote functions build on.
        experimental: { async: true }
      },
      // Writes on the signed-in surfaces are remote forms; see docs/decisions.md,
      // "Writes are remote forms, reads are loads".
      experimental: { remoteFunctions: true },
      adapter,
      // Its own generated files under vitest: Kit writes the suite's `.env.test`
      // values into `generated/dev/env/config.js`, and a dev server sharing the
      // directory reloads that file and runs on them until restarted.
      outDir: testing ? '.svelte-kit/test' : undefined
    })
  ],
  resolve: {
    // The adapter emulates `cloudflare:workers` for dev and preview and is not
    // loaded under vitest, where the suite binds its own buckets (tests/support).
    alias: testing
      ? {
          'cloudflare:workers': fileURLToPath(
            new URL('./src/tests/support/cloudflare-workers.ts', import.meta.url)
          )
        }
      : {}
  },
  test: {
    environment: 'node',
    include: [TEST_FILE_GLOB],
    expect: { requireAssertions: true },
    // Threads, not the default forks: cheaper to start per worker.
    pool: 'threads',
    // One module registry per worker, not per file: re-importing the server
    // graph for every spec cost ~3x the tests themselves. Safe because no spec
    // mocks a module; every swap is in setup.ts (docs/decisions.md, "The suite
    // shares one module registry per worker").
    isolate: false,
    // Vitest uses one worker fewer than the CPUs, which on GitHub's 2-vCPU
    // runner is one: the suite ran serially there. Locally that default is
    // too many: each worker holds its own PGlite and server graph (~0.5 GB),
    // so 15 workers on a 16-core laptop peaked at 8.5 GB and got the run
    // OOM-killed, and ran slower than 6 (14.6s against 8.0s).
    maxWorkers: process.env.CI ? '100%' : 6,
    // The database mock is lazy, so a pure unit test never starts Postgres, and
    // the one-time migration runs inside whichever `beforeEach` or fixture
    // first touches it. The default 10s was close on a loaded runner.
    hookTimeout: 30_000,
    // A job test runs a whole pass; on a loaded 2-vCPU runner the default 5s
    // has tripped. Room, not a target: the suite's slowest test is about 1s.
    testTimeout: 15_000,
    // setup.ts loads .env.test and installs every module swap.
    setupFiles: ['./src/tests/support/setup.ts'],
    // Files the specs never import but depend on.
    forceRerunTriggers: [...configDefaults.forceRerunTriggers, '**/drizzle/**', '**/.env.test'],
    // Transformed modules on disk between local runs.
    fsModuleCache: !process.env.CI
  }
});
