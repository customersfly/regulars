import type { SessionUser, Session } from '$lib/server/auth';
import type { R2Bucket } from '@cloudflare/workers-types';

// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
  namespace App {
    interface Locals {
      // Inferred from our own auth instance rather than better-auth's base
      // types, so `role` (admin plugin) is visible to every load function and
      // action. Which restaurants the account reaches is deliberately not here:
      // it is a `restaurant_member` lookup, not a field on the session.
      user?: SessionUser;
      session?: Session;
    }

    // interface Error {}
    // interface PageData {}
    // interface PageState {}

    interface Platform {
      env: {
        UPLOADS: R2Bucket;
        // Preview deployments only, and read through `getUpload` alone: a
        // preview's rows are a Neon branch of production and name objects only
        // production's bucket holds. Optional because production and local dev
        // bind nothing here — which is what makes the fallback inert there.
        // Never written to; see $lib/server/uploads and decisions.md §42.
        UPLOADS_FALLBACK?: R2Bucket;
      };
    }
  }
}

export {};
