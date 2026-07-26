import { createAuthClient } from 'better-auth/svelte';
import { inferAdditionalFields } from 'better-auth/client/plugins';
import type { auth } from '$lib/server/auth';

// Only the session shape is inferred from the server instance — a type-level
// import, so nothing server-side is bundled. Sign-in and admin actions all run
// through form actions rather than the client, so their plugins aren't needed
// here.
export const authClient = createAuthClient({
  plugins: [inferAdditionalFields<typeof auth>()]
});
