import { createAuthClient } from 'better-auth/client';

const client = createAuthClient();

/**
 * Ends the session; the caller decides where to go next (usually `invalidateAll` or `/`).
 * Throws when the server did not end it: Better Auth's client reports errors as a value.
 */
export async function signOut(): Promise<void> {
  const { error } = await client.signOut();
  if (error) throw new Error(error.message ?? error.statusText);
}
