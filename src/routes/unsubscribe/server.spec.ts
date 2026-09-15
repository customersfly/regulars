import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../tests/support/db';
import { makeCustomer, makeRestaurant } from '../../tests/support/seed';
import { customer } from '$lib/server/db/schema';
import { actions, load } from './+page.server';

/**
 * The email opt-out — the one route besides the webhook that owns real logic
 * rather than delegating to a module, and the one write in the app a guest has
 * a legal right to. It takes nothing but a URL, so it is driven directly.
 */

const url = (token?: string) =>
  new URL(`https://test.local/unsubscribe${token !== undefined ? `?token=${token}` : ''}`);

// The generated PageServerLoad admits `void`, which this load never returns;
// narrowed so the assertions can read `.status` without a per-call cast.
const loadWith = (token?: string) =>
  load({ url: url(token) } as Parameters<typeof load>[0]) as Promise<
    Exclude<Awaited<ReturnType<typeof load>>, void>
  >;
const optOut = (token?: string) =>
  actions.default({ url: url(token) } as Parameters<(typeof actions)['default']>[0]);

async function guest(over: Parameters<typeof makeCustomer>[1] = {}) {
  const rest = await makeRestaurant({ name: 'Testaurant' });
  const cust = await makeCustomer(rest.id, over);
  return cust;
}

async function optedOutAt(customerId: string) {
  const db = await testDb();
  const [row] = await db.select().from(customer).where(eq(customer.id, customerId));
  return row.emailOptedOutAt;
}

describe('the unsubscribe page', () => {
  beforeEach(resetDb);

  it('asks for confirmation, naming the restaurant the guest is leaving', async () => {
    const cust = await guest();
    expect(await loadWith(cust.unsubscribeToken)).toEqual({
      status: 'confirm',
      restaurantName: 'Testaurant',
      // Carried so the page can wear the restaurant's own mark.
      logoKey: null,
      accent: null
    });
  });

  it('does NOT opt the guest out just for opening the link', async () => {
    // Email link-scanners issue GET requests. If viewing the page were the
    // opt-out, security software would unsubscribe guests who never clicked —
    // the confirmation form's POST is the only thing that may write.
    const cust = await guest();
    await loadWith(cust.unsubscribeToken);
    expect(await optedOutAt(cust.id)).toBeNull();
  });

  it('says so when the guest is already opted out', async () => {
    const cust = await guest({ emailOptedOutAt: new Date() });
    expect((await loadWith(cust.unsubscribeToken)).status).toBe('already');
  });

  it('treats a missing or unknown token as not found', async () => {
    expect((await loadWith()).status).toBe('not-found');
    expect((await loadWith('no-such-token')).status).toBe('not-found');
  });
});

describe('the opt-out action', () => {
  beforeEach(resetDb);

  it('stops email for exactly the guest whose token it is', async () => {
    const cust = await guest();
    const bystander = await guest();

    expect(await optOut(cust.unsubscribeToken)).toEqual({ done: true });
    expect(await optedOutAt(cust.id)).toBeInstanceOf(Date);
    expect(await optedOutAt(bystander.id)).toBeNull();
  });

  it('keeps the first opt-out timestamp when the form is posted again', async () => {
    // The timestamp is the compliance record of when consent was withdrawn;
    // a resubmitted form must not move it forward.
    const first = new Date('2026-07-01T12:00:00Z');
    const cust = await guest({ emailOptedOutAt: first });

    await optOut(cust.unsubscribeToken);
    expect(await optedOutAt(cust.id)).toEqual(first);
  });

  it('reports success for an unknown token, giving enumeration nothing', async () => {
    // The response must not reveal whether a guessed token exists.
    expect(await optOut('no-such-token')).toEqual({ done: true });
    expect(await optOut()).toEqual({ done: true });
  });

  it('leaves the SMS channel alone', async () => {
    // Texts are stopped by replying STOP, which Twilio enforces itself. This
    // page opting SMS out too would create a second, app-only kind of opt-out.
    const cust = await guest({ smsConsentAt: new Date() });
    await optOut(cust.unsubscribeToken);

    const db = await testDb();
    const [row] = await db.select().from(customer).where(eq(customer.id, cust.id));
    expect(row.smsOptedOutAt).toBeNull();
    expect(row.smsConsentAt).toBeInstanceOf(Date);
  });
});
