import { beforeEach, describe, expect, it } from 'vitest';
import { findRow, resetDb } from '../../tests/support/db';
import { thrownBy } from '../../tests/support/thrown';
import { makeCustomer, makeRestaurant } from '../../tests/support/seed';
import { customer } from '$lib/server/db/schema';
import { actions, load } from './+page.server';

const url = (token?: string) =>
  new URL(`https://test.local/unsubscribe${token !== undefined ? `?token=${token}` : ''}`);

const loadWith = (token?: string) =>
  load({ url: url(token) } as Parameters<typeof load>[0]) as Promise<Record<string, unknown>>;
const optOut = (token?: string) =>
  actions.default({ url: url(token) } as Parameters<(typeof actions)['default']>[0]);

async function guest(over: Parameters<typeof makeCustomer>[1] = {}) {
  const rest = await makeRestaurant({ name: 'Testaurant' });
  const cust = await makeCustomer(rest.id, over);
  return cust;
}

const optedOutAt = async (customerId: string) =>
  (await findRow(customer, customerId)).emailOptedOutAt;

describe('the unsubscribe page', () => {
  beforeEach(resetDb);

  it('asks for confirmation, naming the restaurant the guest is leaving', async () => {
    const cust = await guest();
    expect(await loadWith(cust.unsubscribeToken)).toMatchObject({
      subscribed: true,
      restaurantName: 'Testaurant',
      logoKey: null,
      accent: null
    });
  });

  it('does NOT opt the guest out just for opening the link', async () => {
    // Link scanners issue GETs; only the confirmation POST may write.
    const cust = await guest();
    await loadWith(cust.unsubscribeToken);
    expect(await optedOutAt(cust.id)).toBeNull();
  });

  it('says so when the guest is already opted out', async () => {
    const cust = await guest({ emailOptedOutAt: new Date() });
    expect(await loadWith(cust.unsubscribeToken)).toMatchObject({ subscribed: false });
  });

  it('answers 404 for a missing or unknown token', async () => {
    expect(await thrownBy(() => loadWith())).toMatchObject({ status: 404 });
    expect(await thrownBy(() => loadWith('no-such-token'))).toMatchObject({ status: 404 });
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
    // The compliance record of when consent was withdrawn.
    const first = new Date('2026-07-01T12:00:00Z');
    const cust = await guest({ emailOptedOutAt: first });

    await optOut(cust.unsubscribeToken);
    expect(await optedOutAt(cust.id)).toEqual(first);
  });

  it('reports success for an unknown token, giving enumeration nothing', async () => {
    expect(await optOut('no-such-token')).toEqual({ done: true });
    expect(await optOut()).toEqual({ done: true });
  });

  it('leaves the SMS channel alone', async () => {
    // Texts are stopped by replying STOP, which Twilio enforces itself.
    const cust = await guest({ smsConsentAt: new Date() });
    await optOut(cust.unsubscribeToken);

    const row = await findRow(customer, cust.id);
    expect(row.smsOptedOutAt).toBeNull();
    expect(row.smsConsentAt).toBeInstanceOf(Date);
  });
});
