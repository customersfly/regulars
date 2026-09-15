import type { SessionUser, Session } from '$lib/server/auth';
import type { R2Bucket } from '@cloudflare/workers-types';

// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
  namespace App {
    interface Locals {
      // Inferred from our own auth instance so `role` is visible. Which
      // restaurants the account reaches is a `restaurant_member` lookup, not a
      // field on the session.
      user?: SessionUser;
      session?: Session;
    }

    // interface Error {}
    // interface PageData {}
    // interface PageState {}

    interface Platform {
      env: {
        UPLOADS: R2Bucket;
        // Preview deployments only, read through `getUpload` alone and never
        // written to. See $lib/server/uploads.
        UPLOADS_FALLBACK?: R2Bucket;
      };
    }
  }
}

export {};
