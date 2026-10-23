import { describe, expect } from 'vitest';
import { customer } from '#lib/server/db/schema.js';
import { routeEvent, settle } from '../../../tests/support/requests';
import { makeCustomer, makeRestaurant } from '../../../tests/support/seed';
import { test } from '../../../tests/support/test';
import { GET } from './+server';

// The short link a guest shares: it resolves onto the ordinary signup page and
// leaves the crediting to the signup action.

async function visit(code: string, ip?: string) {
  const event = await routeEvent('/r/[code]', { params: { code }, ip });
  return settle(() => GET(event as unknown as Parameters<typeof GET>[0]));
}

describe('the referral link', () => {
  test('lands on the guest’s own signup page with the code, however typed, writing nothing', async ({
    db
  }) => {
    const rest = await makeRestaurant();
    const cust = await makeCustomer(rest.id);
    const before = await db.select().from(customer);

    expect(await visit(` ${cust.referralCode.toUpperCase()} `)).toEqual({
      kind: 'redirect',
      status: 302,
      location: `/${rest.slug}/vip?ref=${cust.referralCode}`
    });
    expect(await db.select().from(customer)).toEqual(before);
  });

  test.for<[string, () => Promise<string>]>([
    ['a code that means nothing', async () => 'not-a-code'],
    ['a blank code', async () => ' '],
    [
      'the demo, which runs no referral programme',
      async () => (await makeCustomer((await makeRestaurant({ isDemo: true })).id)).referralCode
    ]
  ])('is a dead end for %s', async ([, codeOf], { db: _db }) => {
    expect(await visit(await codeOf())).toMatchObject({ kind: 'error', status: 404 });
  });

  test('refuses an address that hammers it, and nobody else', async ({ db: _db }) => {
    const cust = await makeCustomer((await makeRestaurant()).id);

    for (let i = 0; i < 60; i++) await visit(cust.referralCode, '198.51.100.1');

    expect(await visit(cust.referralCode, '198.51.100.1')).toMatchObject({
      kind: 'error',
      status: 429
    });
    expect(await visit(cust.referralCode, '198.51.100.2')).toMatchObject({ kind: 'redirect' });
  });
});
