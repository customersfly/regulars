import { goto } from '$app/navigation';
import { toast } from 'svelte-sonner';
import { signOut as endSession } from '#lib/auth-client.js';

/** Who the root layout says is signed in. */
export interface HeaderUser {
  id: string;
  email: string;
  name: string;
  role: 'admin' | null;
  image?: string | null;
}

/** Ends the session, then goes home with every layout's data reloaded. */
export async function signOut() {
  try {
    await endSession();
  } catch {
    toast.error('You’re still signed in. Check your connection and try again.');
    return;
  }
  // Home, not a reload: a signed-in page would only bounce to sign in.
  await goto('/', { invalidateAll: true });
}
