// See https://svelte.dev/docs/kit/types#app.d.ts for information about these
// interfaces. A script, not a module (no top-level import), so the `declare
// module` below declares `cloudflare:workers` rather than augmenting it.
declare namespace App {
  interface Locals {
    user?: import('#lib/server/auth.js').SessionUser;
    /** The route's restaurant, loaded and authorized by `authorize` in the hook. */
    restaurant?: import('#lib/server/db/schema.js').Restaurant;
  }
}

// The Worker's bindings (wrangler.jsonc), read only by `#lib/server/uploads`,
// typed with its DOM-shaped `UploadBucket` rather than workers-types.
declare module 'cloudflare:workers' {
  export const env: {
    UPLOADS: import('#lib/server/uploads.js').UploadBucket;
    // Preview deployments only, read through `getUpload` alone and never written to.
    UPLOADS_FALLBACK?: import('#lib/server/uploads.js').UploadBucket;
  };
}
