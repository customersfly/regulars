import { goto } from '$app/navigation';
import { toast } from 'svelte-sonner';
import { createAuthClient } from 'better-auth/client';

const client = createAuthClient();

/** Ends the session, then goes home with every layout's data reloaded. */
export async function signOut() {
  try {
    // The client returns a refusal as a value; only a lost connection throws.
    const { error } = await client.signOut();
    if (error) throw error;
  } catch {
    toast.error('You’re still signed in. Check your connection and try again.');
    return;
  }
  // Home, not a reload: a signed-in page would only bounce to sign in.
  await goto('/', { invalidateAll: true });
}
