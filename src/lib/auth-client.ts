import { createAuthClient } from 'better-auth/svelte';

// Sign-out is the one call made from the browser. Sign-in and the admin actions
// run through form actions, and the signed-in user comes from layout data.
export const authClient = createAuthClient();
