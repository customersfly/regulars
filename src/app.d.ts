import type { User, Session } from 'better-auth';
import type { R2Bucket } from '@cloudflare/workers-types';

// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
  namespace App {
    interface Locals {
      user?: User;
      session?: Session;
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
