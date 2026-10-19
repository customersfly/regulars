import type { UploadBucket } from '#lib/server/uploads.js';

/**
 * What `cloudflare:workers` is under vitest (vite.config.ts aliases it here):
 * the Worker's bindings, which the adapter emulates for dev and preview but
 * which no test run has. Empty unless a spec binds a bucket; setup.ts clears
 * it before every test, so a spec that binds nothing sees no bucket at all.
 */
export const env: { UPLOADS?: UploadBucket; UPLOADS_FALLBACK?: UploadBucket } = {};

/**
 * Binds the R2 buckets for the current test, replacing any bound before. Only
 * specs and this support may spell UPLOADS_FALLBACK (`meta.spec.ts`).
 */
export function bindBuckets(buckets: { UPLOADS?: UploadBucket; UPLOADS_FALLBACK?: UploadBucket }) {
  unbindBuckets();
  Object.assign(env, buckets);
}

/** No bucket bound, as on a deployment without uploads configured. */
export function unbindBuckets() {
  delete env.UPLOADS;
  delete env.UPLOADS_FALLBACK;
}
