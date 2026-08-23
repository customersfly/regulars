import { defineConfig } from 'vitest/config';
import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';

// The specs that call `vi.resetModules()` to re-read module-scope state (an
// adapter's cached client, the demo memo). They run in the `isolated` project
// with vitest's default per-file isolation, because a reset in a shared module
// registry leaves freshly re-imported *real* modules in the cache for every
// file the worker runs afterwards — see the `server` project's comment.
const ISOLATED = [
  'src/lib/server/demo.spec.ts',
  'src/lib/server/email/resend.spec.ts',
  'src/lib/server/sms/twilio.spec.ts'
];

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
          // Threads, not the default forks, and no per-file isolation: the
          // suite's cost is dominated by re-importing the server module graph
          // per spec file (~3x the time spent in the tests themselves), and
          // sharing one module registry per worker pays for that graph once.
          // Two things make the sharing safe. First, no spec here mocks a
          // module differently from the rest of the suite: the
          // `$env/dynamic/private` mock lives in tests/support/setup.ts
          // precisely because a per-spec factory put a different `env` behind
          // cached modules and leaked it into whichever file ran next
          // (tests/support/env.ts tells the story). Second, no spec here calls
          // `vi.resetModules()` — in a shared registry that strands *real*
          // provider modules in the cache for every later file, which is how a
          // flow spec once dialed the actual Twilio API. Specs that need
          // either belong in the `isolated` project below.
          pool: 'threads',
          isolate: false,
          // setup.ts loads .env.test and swaps the database and environment;
          // server-mocks.ts holds this project's one-instance module mocks —
          // the comment there explains why specs must not register their own.
          setupFiles: ['./src/tests/support/setup.ts', './src/tests/support/server-mocks.ts'],
          // The database mock is lazy on purpose, so a pure unit test never
          // starts Postgres — which means the one-time cost of migrating the
          // whole `drizzle/` folder is paid inside whichever `beforeEach`
          // happens to touch the database first. That is not per-test work and
          // should not be measured against a per-test budget: the default 10s
          // was already close, and adding a migration tipped it into failing
          // the first spec in a worker at random. Raise this, not the test.
          hookTimeout: 30_000,
          include: ['src/**/*.{test,spec}.{js,ts}'],
          exclude: ['src/**/*.svelte.{test,spec}.{js,ts}', ...ISOLATED]
        }
      },
      {
        extends: './vite.config.ts',
        test: {
          name: 'isolated',
          environment: 'node',
          pool: 'threads',
          setupFiles: ['./src/tests/support/setup.ts'],
          hookTimeout: 30_000,
          include: ISOLATED
        }
      }
    ]
  }
});
