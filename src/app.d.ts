// See https://svelte.dev/docs/kit/types#app.d.ts
import type { SessionUser } from '#lib/server/auth.js';

declare global {
  namespace App {
    interface Locals {
      /** Set by `hooks.server.ts` on every request; null when signed out. */
      user: SessionUser | null;
    }
  }
}

export {};
