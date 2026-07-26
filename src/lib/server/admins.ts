import { env } from '$env/dynamic/private';
import { db } from './db';
import { user } from './db/schema';

/**
 * CustomersFly administrators, from the ADMIN_EMAILS env var (comma-separated).
 * This is the bootstrap: there is no first-run signup screen and no seed script,
 * so the only way an admin account comes into being is by being listed here and
 * then asking for a sign-in code.
 */
function adminEmails(): string[] {
  return (env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

export function isAdminEmail(email: string): boolean {
  return adminEmails().includes(email.trim().toLowerCase());
}

/**
 * Creates (or promotes) the admin account for a listed email, so that requesting
 * a sign-in code is all it takes to bootstrap the first administrator. Safe to
 * call on every attempt: it is a single idempotent upsert, and it does nothing
 * at all for an email that isn't listed.
 *
 * Removing an address from ADMIN_EMAILS does not demote the existing account —
 * this only ever grants.
 */
export async function ensureAdminUser(email: string): Promise<void> {
  const normalized = email.trim().toLowerCase();
  if (!isAdminEmail(normalized)) return;
  await db
    .insert(user)
    .values({
      id: crypto.randomUUID(),
      // Placeholder until they set a real one; the local part reads better than
      // the full address in "Hi, <name>".
      name: normalized.split('@')[0],
      email: normalized,
      // They prove control of the inbox by entering the code we email there,
      // which is the same evidence a verification link would give us.
      emailVerified: true,
      role: 'admin'
    })
    .onConflictDoUpdate({ target: user.email, set: { role: 'admin' } });
}
