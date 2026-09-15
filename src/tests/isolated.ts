/**
 * The spec files that run in the `isolated` vitest project (per-file isolation)
 * because they call `vi.resetModules()`, which in the shared registry would
 * strand real modules in the cache. meta.spec.ts fails any spec that resets
 * modules without being listed here.
 */
export const ISOLATED_SPECS = [
  'src/lib/server/demo.spec.ts',
  'src/lib/server/email/resend.spec.ts',
  'src/lib/server/sms/twilio.spec.ts'
];

/**
 * Every filename vitest collects: vite.config.ts includes by the glob,
 * meta.spec.ts scans by the regex. They MUST describe the same set, or a file
 * runs with `isolate: false` while invisible to the guards.
 */
export const TEST_FILE_GLOB = 'src/**/*.{test,spec}.{js,ts}';
export const TEST_FILE = /\.(test|spec)\.(js|ts)$/;
