import { createAuthClient } from 'better-auth/client';

const client = createAuthClient();

/** Ends the session; the caller decides where to go next (usually `invalidateAll` or `/`). */
export async function signOut(): Promise<void> {
	await client.signOut();
}
