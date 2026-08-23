import { defineConfig } from 'vitest/config';
import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';

export default defineConfig({
  plugins: [
    tailwindcss(),
    sveltekit({
      compilerOptions: {
        // Force runes mode for the project, except for libraries. Can be removed in svelte 6.
        runes: ({ filename }) => filename.split(/[/\\]/).includes('node_modules') ? undefined : true
      },

      // adapter-auto only supports some environments, see https://svelte.dev/docs/kit/adapter-auto for a list.
      // If your environment is not supported, or you settled on a specific environment, switch out the adapter.
      // See https://svelte.dev/docs/kit/adapters for more information about adapters.
      adapter: adapter(),

      typescript: {
        config: (config) => {
          config.include.push('../drizzle.config.ts');
        }
      }
    })
  ],
  test: {
    expect: { requireAssertions: true },
    projects: [
      {
        extends: './vite.config.ts',
        test: {
          name: 'server',
          environment: 'node',
          // Threads, not the default forks: spawning a worker_thread is far
          // cheaper than forking a process, and the suite's cost is dominated
          // by re-importing the server module graph per spec file (~3x the
          // time spent in the tests themselves). Same per-file isolation
          // either way. Do NOT go further to `isolate: false` — specs mock
          // the same modules differently (job-health.spec.ts replaces
          // `$env/dynamic/private` wholesale) and the shared registry leaks
          // one file's mock into the next.
          pool: 'threads',
          // Loads .env.test and swaps the database for an in-process PGlite.
          // See src/tests/support/setup.ts.
          setupFiles: ['./src/tests/support/setup.ts'],
          // The database mock is lazy on purpose, so a pure unit test never
          // starts Postgres — which means the one-time cost of migrating the
          // whole `drizzle/` folder is paid inside whichever `beforeEach`
          // happens to touch the database first. That is not per-test work and
          // should not be measured against a per-test budget: the default 10s
          // was already close, and adding a migration tipped it into failing
          // the first spec in a worker at random. Raise this, not the test.
          hookTimeout: 30_000,
          include: ['src/**/*.{test,spec}.{js,ts}'],
          exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
        }
      }
    ]
  }
});
