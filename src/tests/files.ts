/**
 * Every filename vitest collects: vite.config.ts includes by the glob,
 * meta.spec.ts scans by the regex. They MUST describe the same set, or a file
 * runs in the shared module registry while invisible to the guards.
 */
export const TEST_FILE_GLOB = 'src/**/*.{test,spec}.{js,ts}';
export const TEST_FILE = /\.(test|spec)\.(js|ts)$/;
