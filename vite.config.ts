import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { enhancedImages } from '@sveltejs/enhanced-img';
import { sveltekit } from '@sveltejs/kit/vite';
import { configDefaults, defineConfig } from 'vitest/config';

const testing = Boolean(process.env.VITEST);

// The adapter starts a local Workers runtime, which a test run never needs.
const adapter = testing ? undefined : (await import('@sveltejs/adapter-cloudflare')).default();

export default defineConfig({
  plugins: [
    tailwindcss(),
    enhancedImages(),
    sveltekit({
      compilerOptions: {
        // Force runes mode for the project, except for libraries. Can be removed in svelte 6.
        runes: ({ filename }) =>
          filename.split(/[/\\]/).includes('node_modules') ? undefined : true,
        experimental: { async: true },
      },
      adapter,
      experimental: { remoteFunctions: true },
      // Scripts only from this origin or carrying the response's nonce (Kit's own, and the
      // theme script in app.html). Styles allow inline: components, charts and the guest
      // page's ink set style attributes and <style> tags, and an email preview's `srcdoc`
      // inherits this policy with its inline styles. Other headers are set in hooks.server.ts.
      csp: {
        mode: 'auto',
        directives: {
          'default-src': ['self'],
          'script-src': ['self'],
          'style-src': ['self', 'unsafe-inline'],
          'img-src': ['self', 'data:', 'blob:'],
          'font-src': ['self', 'data:'],
          'object-src': ['none'],
          'base-uri': ['self'],
          'frame-ancestors': ['none'],
        },
      },
      // Kit writes `.env.test` into its generated env module; a dev server sharing the
      // directory would pick those values up.
      outDir: testing ? '.svelte-kit/test' : undefined,
    }),
  ],
  resolve: {
    alias: testing
      ? {
          'cloudflare:workers': fileURLToPath(
            new URL('./src/tests/support/cloudflare-workers.ts', import.meta.url),
          ),
        }
      : {},
  },
  test: {
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    setupFiles: ['./src/tests/support/setup.ts'],
    expect: { requireAssertions: true },
    pool: 'threads',
    // One module graph and one PGlite per worker instead of per file: re-importing the
    // server graph for every spec costs more than the tests. So specs never call vi.mock;
    // every module swap lives in setup.ts.
    isolate: false,
    // A worker's first database test also boots and migrates its PGlite, which takes several
    // seconds when every core does it at once.
    testTimeout: 20_000,
    forceRerunTriggers: [...configDefaults.forceRerunTriggers, '**/drizzle/**', '**/.env.test'],
  },
});
