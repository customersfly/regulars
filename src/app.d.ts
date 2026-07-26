import type { SessionUser, Session } from '$lib/server/auth';
import type { R2Bucket } from '@cloudflare/workers-types';

// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
  namespace App {
    interface Locals {
      // Inferred from our own auth instance rather than better-auth's base
      // types, so `role` (admin plugin) and `restaurantId` (additionalFields)
      // are visible to every load function and action.
      user?: SessionUser;
      session?: Session;
      // Set when the sign-in code email fails to send. Better Auth swallows
      // exceptions thrown from its sendVerificationOTP callback, so this is how
      // the failure reaches the login action (see src/lib/server/auth.ts).
      otpEmailError?: string;
    }

    // interface Error {}
    // interface PageData {}
    // interface PageState {}

    interface Platform {
      env: {
        UPLOADS: R2Bucket;
      }
    }
  }
}

export {};
