import { refreshAll } from '$app/navigation';
import { toast } from 'svelte-sonner';

/** Who the root layout says is signed in. */
export interface HeaderUser {
	id: string;
	email: string;
	name: string;
	role: 'admin' | null;
	image?: string | null;
}

/** Ends the session through Better Auth's sign-out endpoint, then reloads every layout's data. */
export async function signOut() {
	const response = await fetch('/api/auth/sign-out', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: '{}'
	}).catch(() => null);
	if (!response?.ok) {
		toast.error('You’re still signed in. Check your connection and try again.');
		return;
	}
	await refreshAll();
}
