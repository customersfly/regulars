import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { makeCustomer, makeRestaurant } from '../../tests/support/seed';
import { customer } from '$lib/server/db/schema';
import { actions, load } from './+page.server';

/**
 * The mirror of /unsubscribe, and the only way back onto the list. The VIP
 * form deliberately cannot do this job (see the signup spec), so if this route
 * is wrong there is no second path that quietly compensates.
 */

const url = (token?: string) =>
  new URL(`https://test.local/resubscribe${token !== undefined ? `?token=${token}` : ''}`);

// The generated PageServerLoad admits `void`, which this load never returns;
// narrowed so the assertions can read `.status` without a per-call cast.
const loadWith = (token?: string) =>
  load({ url: url(token) } as Parameters<typeof load>[0]) as Promise<
    Exclude<Awaited<ReturnType<typeof load>>, void>
  >;
const resubscribe = (token?: string) =>
  actions.default({ url: url(token) } as Parameters<(typeof actions)['default']>[0]);

const OPTED_OUT = new Date('2026-07-01T12:00:00Z');

// The slug is left to the builder's own counter — two guests in one test are
// two restaurants, and a pinned slug would collide on the unique index.
async function guest(over: Parameters<typeof makeCustomer>[1] = {}) {
  const rest = await makeRestaurant({ name: 'Testaurant' });
  const cust = await makeCustomer(rest.id, over);
  return { rest, cust };
}

async function row(customerId: string) {
  const db = await testDb();
  const [found] = await db.select().from(customer).where(eq(customer.id, customerId));
  return found;
}

describe('the resubscribe page', () => {
  beforeEach(resetDb);

  it('asks for confirmation, naming the restaurant the guest is rejoining', async () => {
    const { rest, cust } = await guest({ emailOptedOutAt: OPTED_OUT });
    expect(await loadWith(cust.unsubscribeToken)).toEqual({
      status: 'confirm',
      restaurantName: 'Testaurant',
      // Carried so the confirmed page can point back at the VIP form.
      restaurantSlug: rest.slug,
      logoKey: null,
      accent: null
    });
  });

  it('does NOT resubscribe the guest just for opening the link', async () => {
    // The counterpart to the same rule on /unsubscribe: link-scanners issue
    // GET requests, and resubscribing on one would put people back on a list
    // they left without anyone ever clicking.
    const { cust } = await guest({ emailOptedOutAt: OPTED_OUT });
    await loadWith(cust.unsubscribeToken);
    expect((await row(cust.id)).emailOptedOutAt).toEqual(OPTED_OUT);
  });

  it('says so when the guest is already subscribed', async () => {
    const { cust } = await guest();
    expect((await loadWith(cust.unsubscribeToken)).status).toBe('already');
  });

  it('treats a missing or unknown token as not found', async () => {
    expect((await loadWith()).status).toBe('not-found');
    expect((await loadWith('no-such-token')).status).toBe('not-found');
  });
});

describe('the resubscribe action', () => {
  beforeEach(resetDb);

  it('restores email for exactly the guest whose token it is', async () => {
    const { cust } = await guest({ emailOptedOutAt: OPTED_OUT });
    const { cust: bystander } = await guest({ emailOptedOutAt: OPTED_OUT });

    expect(await resubscribe(cust.unsubscribeToken)).toEqual({ done: true });
    expect((await row(cust.id)).emailOptedOutAt).toBeNull();
    expect((await row(bystander.id)).emailOptedOutAt).toEqual(OPTED_OUT);
  });

  it('records fresh consent, since this click is the new opt-in', async () => {
    const stale = new Date('2026-01-01T00:00:00Z');
    const { cust } = await guest({ emailOptedOutAt: OPTED_OUT, emailConsentAt: stale });

    await resubscribe(cust.unsubscribeToken);
    const after = await row(cust.id);
    expect(after.emailConsentAt).toBeInstanceOf(Date);
    expect(after.emailConsentAt!.getTime()).toBeGreaterThan(stale.getTime());
  });

  it('leaves a guest who never opted out completely untouched', async () => {
    // Guarded on isNotNull, so a replayed or guessed POST cannot move the
    // consent stamp of someone who was already subscribed.
    const consent = new Date('2026-02-02T00:00:00Z');
    const { cust } = await guest({ emailConsentAt: consent });

    expect(await resubscribe(cust.unsubscribeToken)).toEqual({ done: true });
    const after = await row(cust.id);
    expect(after.emailOptedOutAt).toBeNull();
    expect(after.emailConsentAt).toEqual(consent);
  });

  it('reports success for an unknown token, giving enumeration nothing', async () => {
    expect(await resubscribe('no-such-token')).toEqual({ done: true });
    expect(await resubscribe()).toEqual({ done: true });
  });

  it('leaves the SMS channel alone', async () => {
    // Same split as /unsubscribe, from the other side: texts are governed by
    // Twilio's block list, so this page must not pretend to speak for them.
    const stopped = new Date('2026-06-01T00:00:00Z');
    const { cust } = await guest({ emailOptedOutAt: OPTED_OUT, smsOptedOutAt: stopped });

    await resubscribe(cust.unsubscribeToken);
    expect((await row(cust.id)).smsOptedOutAt).toEqual(stopped);
  });
});
