import { expect } from 'vitest';
import { makeCustomer, makeRestaurant } from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import {
  addPartner,
  findPartner,
  listPartners,
  partnerSignupUrl,
  setPartnerRetired,
} from './partners.ts';

test('a partner code is added once, retired and restored, and keeps crediting', async ({
  db: _db,
}) => {
  const r = await makeRestaurant();
  const added = await addPartner(r.id, { name: 'Main Street Barber', key: ' Barber ' });
  if (!('partner' in added)) throw new Error('not added');
  expect(added.partner.key).toBe('barber');

  // The key is unique per restaurant; another restaurant may use it.
  expect(await addPartner(r.id, { name: 'Again', key: 'barber' })).toMatchObject({
    problems: [['key', expect.any(String)]],
  });
  expect(
    await addPartner((await makeRestaurant()).id, { name: 'B', key: 'barber' }),
  ).toHaveProperty('partner');

  await makeCustomer(r, { partnerId: added.partner.id });
  expect(await setPartnerRetired(r.id, added.partner.id, true)).toMatchObject({
    retiredAt: expect.any(Date),
  });
  // Retired, a key still finds its partner, so a printed card still credits it.
  expect(await findPartner(r.id, 'BARBER')).toMatchObject({ id: added.partner.id });
  expect(await listPartners(r.id)).toMatchObject([{ key: 'barber', signups: 1 }]);
  expect(await setPartnerRetired(r.id, added.partner.id, false)).toMatchObject({ retiredAt: null });
});

test('a key the restaurant does not have finds nobody, so the guest joins as direct', async ({
  db: _db,
}) => {
  const r = await makeRestaurant();
  expect(await findPartner(r.id, 'nobody')).toBeUndefined();
});

test('refuses a key of the wrong shape and touches no other restaurant’s partner', async ({
  db: _db,
}) => {
  const r = await makeRestaurant();
  expect(await addPartner(r.id, { name: 'X', key: 'no spaces!' })).toMatchObject({
    problems: [['key', expect.any(String)]],
  });
  const other = await makeRestaurant();
  const theirs = await addPartner(other.id, { name: 'Y', key: 'corner-shop' });
  if (!('partner' in theirs)) throw new Error('not added');
  expect(await setPartnerRetired(r.id, theirs.partner.id, true)).toBeUndefined();
  expect(partnerSignupUrl('https://a.example', 'luigis', 'corner-shop')).toBe(
    'https://a.example/luigis/vip?via=corner-shop',
  );
});
