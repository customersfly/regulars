// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces. A script, not a module (no
// top-level import), so the `declare module` below declares rather than augments.
declare namespace App {
  interface Locals {
    user?: import('#lib/server/auth.js').SessionUser;
    /** The route's restaurant, loaded and authorized by `authorize` in the hook. */
    restaurant?: import('#lib/server/db/schema.js').Restaurant;
  }
}

// The Worker's bindings (wrangler.jsonc), read only by #lib/server/uploads.
// Typed with its DOM-shaped `UploadBucket`, not workers-types: see uploads.ts.
declare module 'cloudflare:workers' {
  import type { UploadBucket } from '#lib/server/uploads.js';

  export const env: {
    UPLOADS: UploadBucket;
    // Preview deployments only, read through `getUpload` alone and never
    // written to.
    UPLOADS_FALLBACK?: UploadBucket;
  };
}
