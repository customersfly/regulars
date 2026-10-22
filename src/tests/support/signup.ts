import { eq } from 'drizzle-orm';
import { customer } from '#lib/server/db/schema.js';
import { actions, load } from '../../routes/[slug]/vip/+page.server';
import { testDb } from './db';
import { routeEvent, settle } from './requests';

type SignupEvent = Parameters<(typeof actions)['default']>[0];
type LoadEvent = Parameters<typeof load>[0];

/** A number outside the range `makeCustomer` mints from, so no seeded guest holds it. */
export const SIGNUP_PHONE = '+12125550123';

/**
 * The signup page's action, posted as a guest would from `CLIENT_IP` with the
 * consent box ticked, and settled. The guest's details are fixed per spec; a
 * call may override any field, and `request.ip` the address it comes from.
 */
export function signUpAs(guest: { name: string; email: string; phone: string }) {
  return async (slug: string, over: Record<string, string> = {}, request: { ip?: string } = {}) => {
    const event = await routeEvent('/[slug]/vip', {
      params: { slug },
      fields: { ...guest, consent: 'on', ...over },
      ip: request.ip
    });
    return settle(() => actions.default(event as unknown as SignupEvent));
  };
}

/** The signup page's load at `/{slug}/vip{query}`: the credit a link carries onto the form. */
export async function loadSignup(slug: string, query = '') {
  const event = await routeEvent('/[slug]/vip', { params: { slug }, path: `/${slug}/vip${query}` });
  return (await load(event as unknown as LoadEvent)) as {
    via: string | null;
    ref: string | null;
    invitedBy: string | null;
  };
}

/** The guest row a signup wrote, by the address it gave. */
export async function guestByEmail(email: string) {
  const db = await testDb();
  const [row] = await db.select().from(customer).where(eq(customer.email, email));
  return row;
}
