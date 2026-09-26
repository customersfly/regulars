import { eq } from 'drizzle-orm';
import { customer } from '$lib/server/db/schema';
import { actions, load } from '../../routes/[slug]/vip/+page.server';
import { testDb } from './db';
import { formEvent } from './requests';

type SignupEvent = Parameters<(typeof actions)['default']>[0];

/** A number outside the range `makeCustomer` mints from, so no seeded guest holds it. */
export const SIGNUP_PHONE = '+12125550123';

/**
 * The signup page's action, posted as a guest would, from 203.0.113.7, with the
 * consent box ticked. The guest's details are fixed per spec file; a call may
 * override any field. The one request cast the signup specs share.
 */
export function signUpAs(guest: { name: string; email: string; phone: string }) {
  return (slug: string, over: Record<string, string> = {}) =>
    actions.default({
      params: { slug },
      ...formEvent(`https://test.local/${slug}/vip`, { ...guest, consent: 'on', ...over }),
      getClientAddress: () => '203.0.113.7',
      cookies: { set: () => {}, get: () => undefined }
    } as unknown as SignupEvent);
}

/** The signup page's load at `/{slug}/vip{query}`: the credit a link carries onto the form. */
export const loadSignup = (slug: string, query = '') =>
  load({
    params: { slug },
    url: new URL(`https://test.local/${slug}/vip${query}`)
  } as unknown as Parameters<typeof load>[0]) as Promise<{
    via: string | null;
    ref: string | null;
    invitedBy: string | null;
  }>;

/** The guest row a signup wrote, by the address it gave. */
export async function guestByEmail(email: string) {
  const db = await testDb();
  const [row] = await db.select().from(customer).where(eq(customer.email, email));
  return row;
}
