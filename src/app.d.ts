import type { SessionUser } from '$lib/server/auth';
import type { Restaurant } from '$lib/server/db/schema';
import type { UploadBucket } from '$lib/server/uploads';

// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
  namespace App {
    interface Locals {
      user?: SessionUser;
      /** The route's restaurant, loaded and authorized by `authorize` in the hook. */
      restaurant?: Restaurant;
    }

    interface Platform {
      env: {
        UPLOADS: UploadBucket;
        // Preview deployments only, read through `getUpload` alone and never
        // written to. See $lib/server/uploads.
        UPLOADS_FALLBACK?: UploadBucket;
      };
    }
  }
}

export {};
