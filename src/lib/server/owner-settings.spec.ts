import { eq } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import { makeRestaurant } from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import { db } from './db/index.ts';
import { restaurant } from './db/schema.ts';
import { removeLogo, saveAccent, saveLogo, saveOwnerDetails } from './owner-settings.ts';
import { getUpload } from './uploads.ts';

// The eight bytes every PNG starts with: logos are known by their bytes.
const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const details = (values = {}) => ({
  orderingUrl: 'https://order.example.com',
  orderingPhone: '',
  contactEmail: '',
  ...values,
});
const stored = async (id: string) =>
  (await db().select().from(restaurant).where(eq(restaurant.id, id)))[0];

describe('saveOwnerDetails', () => {
  test('with an online door, the link goes only while a phone stays, and the reverse', async ({
    db: _db,
  }) => {
    const r = await makeRestaurant({ orderingUrl: 'https://order.example.com' });
    expect(await saveOwnerDetails(r, details({ orderingUrl: '' }))).toEqual({
      problems: [['orderingUrl', expect.stringContaining('add a phone')]],
    });

    const both = details({ orderingPhone: '(617) 555-0142' });
    expect(await saveOwnerDetails(r, both)).toMatchObject({
      saved: true,
      stored: { orderingPhone: '+16175550142' },
    });
    const withPhone = await stored(r.id);
    expect(withPhone.orderingPhone).toBe('+16175550142');

    expect(
      await saveOwnerDetails(
        withPhone,
        details({ orderingUrl: '', orderingPhone: '617 555 0142' }),
      ),
    ).toMatchObject({ saved: true });
    const phoneOnly = await stored(r.id);
    expect(phoneOnly).toMatchObject({ orderingUrl: null, orderingPhone: '+16175550142' });
    expect(await saveOwnerDetails(phoneOnly, details({ orderingUrl: '' }))).toEqual({
      problems: [['orderingPhone', expect.stringContaining('only way to order')]],
    });
  });

  test('an in-store restaurant may clear both', async ({ db: _db }) => {
    const r = await makeRestaurant({ redemption: 'in-store', orderingUrl: 'https://a.example' });
    expect(await saveOwnerDetails(r, details({ orderingUrl: '' }))).toMatchObject({
      saved: true,
    });
    expect((await stored(r.id)).orderingUrl).toBeNull();
  });

  test.for([
    ['orderingUrl', { orderingUrl: 'ftp://order.example.com' }],
    ['orderingPhone', { orderingPhone: '555' }],
    ['contactEmail', { contactEmail: 'not an address' }],
  ] as const)('refuses a malformed %s', async ([field, values], { db: _db }) => {
    const r = await makeRestaurant({ orderingUrl: 'https://order.example.com' });
    const outcome = await saveOwnerDetails(r, details(values));
    expect(outcome).toEqual({ problems: [[field, expect.any(String)]] });
  });
});

test('stores only a measured ink, the house amber as none', async ({ db: _db }) => {
  const r = await makeRestaurant();
  expect(await saveAccent(r.id, 'olive')).toBe(true);
  expect((await stored(r.id)).accent).toBe('olive');
  expect(await saveAccent(r.id, 'amber')).toBe(true);
  expect((await stored(r.id)).accent).toBeNull();
  expect(await saveAccent(r.id, '#ff0000')).toBe(false);
});

test('uploads, replaces and removes the logo', async ({ db: _db }) => {
  const r = await makeRestaurant();
  const png = new File([PNG_SIGNATURE], 'logo.png', { type: 'image/png' });
  expect(await saveLogo(r, undefined)).toEqual({ problem: 'Choose an image first.' });
  expect(await saveLogo(r, new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' }))).toEqual({
    problem: expect.stringContaining('PNG'),
  });

  expect(await saveLogo(r, png)).toEqual({ saved: true });
  const first = (await stored(r.id)).logoKey!;
  expect(await getUpload(first)).not.toBeNull();

  expect(await saveLogo({ ...r, logoKey: first }, png)).toEqual({ saved: true });
  const second = (await stored(r.id)).logoKey!;
  expect(await getUpload(first)).toBeNull();

  expect(await removeLogo({ ...r, logoKey: second })).toBe(true);
  expect((await stored(r.id)).logoKey).toBeNull();
  expect(await getUpload(second)).toBeNull();
});
