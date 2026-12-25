import { expect } from 'vitest';
import { makeCustomer, makeRestaurant } from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import { findReferrer, followReferralLink } from './referrals.ts';

test('a code credits only inside its own restaurant, however it was typed', async ({ db: _db }) => {
  const r = await makeRestaurant();
  const friend = await makeCustomer(r, { name: '  Grace Hopper ' });
  const typed = ` ${friend.referralCode.toUpperCase()} `;

  expect(await findReferrer(r.id, typed)).toEqual({
    id: friend.id,
    referralCode: friend.referralCode,
    firstName: 'Grace',
  });
  expect(await findReferrer((await makeRestaurant()).id, typed)).toBeUndefined();
});

test('/r lands on the code’s signup page, never the demo’s, and limits an address that hammers it', async ({
  db: _db,
}) => {
  const r = await makeRestaurant({ slug: 'the-oak' });
  const friend = await makeCustomer(r);
  const demoGuest = await makeCustomer(await makeRestaurant({ isDemo: true }));

  expect(await followReferralLink(friend.referralCode.toUpperCase(), '198.51.100.1')).toEqual({
    kind: 'signup',
    path: `/the-oak/vip?ref=${friend.referralCode}`,
  });
  expect(await followReferralLink(demoGuest.referralCode, '198.51.100.1')).toEqual({
    kind: 'gone',
  });
  expect(await followReferralLink('nobody', '198.51.100.1')).toEqual({ kind: 'gone' });

  for (let n = 0; n < 60; n++) await followReferralLink('nobody', '198.51.100.2');
  expect(await followReferralLink(friend.referralCode, '198.51.100.2')).toEqual({
    kind: 'limited',
  });
  expect(await followReferralLink(friend.referralCode, '198.51.100.3')).toMatchObject({
    kind: 'signup',
  });
});
