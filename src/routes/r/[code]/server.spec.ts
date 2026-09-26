import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testDb } from '../../../tests/support/db';
import { makeCustomer, makeRestaurant } from '../../../tests/support/seed';
import { thrownBy } from '../../../tests/support/thrown';
import { customer } from '$lib/server/db/schema';
import { GET } from './+server';

// The short link a guest shares: it resolves onto the ordinary signup page and
// leaves the crediting to the signup action.

/** Calls the handler and returns the thrown redirect or error response. */
async function visit(code: string, ip = '203.0.113.9') {
  const thrown = await thrownBy(() =>
    GET({ params: { code }, getClientAddress: () => ip } as unknown as Parameters<typeof GET>[0])
  );
  if (!thrown) throw new Error('handler returned without redirecting');
  return thrown;
}

describe('the referral link', () => {
  beforeEach(resetDb);

  it('lands on the guest’s own restaurant’s signup page, carrying the code', async () => {
    const rest = await makeRestaurant();
    const cust = await makeCustomer(rest.id);

    const result = await visit(cust.referralCode);

    expect(result.status).toBe(302);
    expect(result.location).toBe(`/${rest.slug}/vip?ref=${cust.referralCode}`);
  });

  it('reads a code however it was typed', async () => {
    const rest = await makeRestaurant();
    const cust = await makeCustomer(rest.id);

    const result = await visit(` ${cust.referralCode.toUpperCase()} `);

    expect(result.location).toBe(`/${rest.slug}/vip?ref=${cust.referralCode}`);
  });

  it('is a dead end for a code that means nothing', async () => {
    expect((await visit('not-a-code')).status).toBe(404);
    expect((await visit(' ')).status).toBe(404);
  });

  it('is a dead end on the demo, whose guests are gone within the hour', async () => {
    const demo = await makeRestaurant({ isDemo: true });
    const cust = await makeCustomer(demo.id);

    expect((await visit(cust.referralCode)).status).toBe(404);
  });

  it('refuses an address that hammers it, and nobody else', async () => {
    const rest = await makeRestaurant();
    const cust = await makeCustomer(rest.id);

    let last;
    for (let i = 0; i < 61; i++) last = await visit(cust.referralCode, '198.51.100.1');

    expect(last!.status).toBe(429);
    expect((await visit(cust.referralCode, '198.51.100.2')).status).toBe(302);
  });

  it('never writes', async () => {
    const rest = await makeRestaurant();
    const cust = await makeCustomer(rest.id);
    const db = await testDb();
    const before = await db.select().from(customer);

    await visit(cust.referralCode);

    expect(await db.select().from(customer)).toEqual(before);
  });
});

describe('a guest’s referral code', () => {
  beforeEach(resetDb);

  it('is minted by the database, short and distinct', async () => {
    const rest = await makeRestaurant();
    const codes = new Set<string>();
    for (let i = 0; i < 5; i++) codes.add((await makeCustomer(rest.id)).referralCode);

    expect(codes.size).toBe(5);
    for (const code of codes) expect(code).toMatch(/^[0-9a-f]{12}$/);
  });
});
