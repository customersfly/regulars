/**
 * The spec files that run in the `isolated` vitest project — vitest's default
 * per-file isolation — instead of the `server` project's shared module
 * registry. One reason earns a file a place here: it calls
 * `vi.resetModules()` to re-read module-scope state (an adapter's cached
 * client, the demo memo), which in a shared registry strands freshly
 * re-imported *real* modules in the cache for every file the worker runs
 * afterwards.
 *
 * Imported by vite.config.ts (to include/exclude the files per project) and
 * by meta.spec.ts, whose guard fails any spec that resets modules without
 * being listed here — membership is enforced, not remembered.
 */
export const ISOLATED_SPECS = [
  'src/lib/server/demo.spec.ts',
  'src/lib/server/email/resend.spec.ts',
  'src/lib/server/sms/twilio.spec.ts'
];

/**
 * Every filename vitest collects, in the two forms the two consumers need:
 * vite.config.ts includes files by the glob, meta.spec.ts scans them by the
 * regex. They MUST describe the same set — the guards cover exactly the files
 * the runner executes, and a spelling the glob accepts but the regex misses
 * (this started as `*.spec.ts` alone) is a file that runs with
 * `isolate: false` while being invisible to every rule above. The guard's
 * pattern sanity check probes each spelling for that reason.
 */
export const TEST_FILE_GLOB = 'src/**/*.{test,spec}.{js,ts}';
export const TEST_FILE = /\.(test|spec)\.(js|ts)$/;
