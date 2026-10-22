import { describe, expect } from 'vitest';
import { restaurant, type Restaurant } from '$lib/server/db/schema';
import { findRow } from '../../../../tests/support/db';
import { fakeBucket, uploadsPlatform, type FakeBucket } from '../../../../tests/support/r2';
import { routeEvent, settle } from '../../../../tests/support/requests';
import { makeMember, makeRestaurant } from '../../../../tests/support/seed';
import { test } from '../../../../tests/support/test';
import { actions, load } from './+page.server';

// The logo's replace order is store-new, point-row, delete-old; the bucket's
// `watch` reads the row as each write found it.

type Owner = { id: string };

/** A restaurant `owner` is a member of. */
async function ownedBy(owner: Owner, over: Parameters<typeof makeRestaurant>[0] = {}) {
  const rest = await makeRestaurant(over);
  await makeMember(owner.id, rest.id);
  return rest;
}

async function post(
  owner: Owner,
  action: keyof typeof actions,
  rest: Restaurant,
  opts: { fields?: Record<string, string | File>; bucket?: FakeBucket | null } = {}
) {
  const event = await routeEvent('/dashboard/[slug]/settings', {
    user: owner,
    params: { slug: rest.slug },
    fields: opts.fields ?? {},
    platform: opts.bucket === null ? undefined : uploadsPlatform(opts.bucket ?? fakeBucket())
  });
  return settle(() =>
    actions[action](event as unknown as Parameters<typeof actions.saveAccent>[0])
  );
}

const rowOf = (rest: Restaurant) => findRow(restaurant, rest.id);

const pngFile = () => new File([new Uint8Array(16)], 'logo.png', { type: 'image/png' });

describe('/dashboard/[slug]/settings', () => {
  test('hands the page the owner’s own fields, a missing reply address as an empty string', async ({
    owner
  }) => {
    const rest = await ownedBy(owner, { contactEmail: null, orderingPhone: '+16175550142' });
    const event = await routeEvent('/dashboard/[slug]/settings', {
      user: owner,
      params: { slug: rest.slug }
    });

    const data = await load(event as unknown as Parameters<typeof load>[0]);

    expect(data).toMatchObject({
      orderingUrl: rest.orderingUrl,
      // As a person reads it; the save parses it back.
      orderingPhone: '(617) 555-0142',
      // The field is bound to it; `null` would render the string "null".
      contactEmail: '',
      // `.env.test`'s EMAIL_FROM, read from the environment rather than hardcoded in the page.
      sendingAddress: 'vip@test.local',
      logoAccept: expect.stringContaining('image/png')
    });
  });

  // Validation matches the admin form: required with an online door, absolute http(s) when given.
  test.for([
    ['saves a new ordering site', 'online', 'https://order.new.test/menu', 'saved'],
    ['refuses an empty ordering site while offers open online', 'both', '', 'refused'],
    [
      'refuses an ordering site that is not a full http(s) address',
      'online',
      'order.new.test',
      'refused'
    ],
    ['lets an in-store-only restaurant clear its ordering site', 'in-store', '', 'saved']
  ] as const)('%s', async ([, redemption, orderingUrl, result], { owner }) => {
    const rest = await ownedBy(owner, { redemption });

    const outcome = await post(owner, 'saveOrderingUrl', rest, { fields: { orderingUrl } });

    if (result === 'saved') {
      expect(outcome).toMatchObject({ kind: 'data', data: { orderingSaved: true } });
      expect((await rowOf(rest)).orderingUrl).toBe(orderingUrl || null);
    } else {
      expect(outcome).toMatchObject({ kind: 'fail', status: 400 });
      expect((await rowOf(rest)).orderingUrl).toBe(rest.orderingUrl);
    }
  });

  // Optional in every mode, so clearing is a save; a number that will not dial is refused.
  test.for([
    ['stores the phone for orders as E.164', '(617) 555-0142', '+16175550142', 'saved'],
    ['refuses a number that will not dial, keeping the stored one', '555-0142', null, 'refused'],
    ['lets the owner clear the number, and says so', '  ', null, 'saved']
  ] as const)('%s', async ([, orderingPhone, stored, result], { owner }) => {
    const rest = await ownedBy(owner, { orderingPhone: '+16175550100' });

    const outcome = await post(owner, 'saveOrderingPhone', rest, { fields: { orderingPhone } });

    if (result === 'saved') {
      expect(outcome).toMatchObject({
        kind: 'data',
        data: { phoneSaved: true, cleared: stored === null }
      });
      expect((await rowOf(rest)).orderingPhone).toBe(stored);
    } else {
      expect(outcome).toMatchObject({ kind: 'fail', status: 400 });
      expect((await rowOf(rest)).orderingPhone).toBe('+16175550100');
    }
  });

  // `cleared` is what lets the page say "replies now reach nobody" instead of "saved".
  test.for([
    [
      'points guest replies at a new address, lower-cased',
      '  Hello@Bella.TEST ',
      'hello@bella.test'
    ],
    ['lets the owner clear the reply address, and says so', '   ', null]
  ] as const)('%s', async ([, contactEmail, stored], { owner }) => {
    const rest = await ownedBy(owner, { contactEmail: 'old@bella.test' });

    const outcome = await post(owner, 'saveContactEmail', rest, { fields: { contactEmail } });

    expect(outcome).toMatchObject({
      kind: 'data',
      data: { contactSaved: true, cleared: stored === null }
    });
    expect((await rowOf(rest)).contactEmail).toBe(stored);
  });

  test('rejects a reply address that is not one, and keeps the stored value', async ({ owner }) => {
    const rest = await ownedBy(owner, { contactEmail: 'old@bella.test' });

    const outcome = await post(owner, 'saveContactEmail', rest, {
      fields: { contactEmail: 'not-an-address' }
    });

    expect(outcome).toMatchObject({ kind: 'fail', status: 400 });
    expect((await rowOf(rest)).contactEmail).toBe('old@bella.test');
  });

  test('stores a known ink, and stores the house amber as no choice at all', async ({ owner }) => {
    const rest = await ownedBy(owner);

    const navy = await post(owner, 'saveAccent', rest, { fields: { accent: 'navy' } });
    const storedNavy = (await rowOf(rest)).accent;
    // "Never chose" and "chose the default" are one state.
    await post(owner, 'saveAccent', rest, { fields: { accent: 'amber' } });

    expect(navy).toMatchObject({ kind: 'data', data: { accentSaved: true } });
    expect(storedNavy).toBe('navy');
    expect((await rowOf(rest)).accent).toBeNull();
  });

  test('refuses a colour that is not on the measured list, and keeps the stored one', async ({
    owner
  }) => {
    const rest = await ownedBy(owner, { accent: 'forest' });

    const outcome = await post(owner, 'saveAccent', rest, { fields: { accent: '#ff00ff' } });

    expect(outcome).toMatchObject({ kind: 'fail', status: 400 });
    expect((await rowOf(rest)).accent).toBe('forest');
  });

  test('replaces the logo: stores the new file, points the row at it, then deletes the old one', async ({
    owner
  }) => {
    const rest = await ownedBy(owner, { logoKey: 'old.png' });
    const seen: [string, string | null][] = [];
    const bucket = fakeBucket({
      watch: async (call) => seen.push([call, (await rowOf(rest)).logoKey])
    });

    const outcome = await post(owner, 'uploadLogo', rest, { fields: { logo: pngFile() }, bucket });

    const key = (await rowOf(rest)).logoKey;
    expect(outcome).toMatchObject({ kind: 'data', data: { uploaded: true } });
    expect(key).toMatch(/\.png$/);
    expect(seen).toEqual([
      [`put:${key}`, 'old.png'],
      ['delete:old.png', key]
    ]);
    expect(bucket.store.get(key!)?.contentType).toBe('image/png');
  });

  test.for([
    [
      'a logo that is not a raster image',
      new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' }),
      true,
      400
    ],
    ['an upload with no file', undefined, true, 400],
    ['a logo while the bucket is not bound', pngFile(), false, 500]
  ] as const)(
    'refuses %s, leaving the logo as it was',
    async ([, logo, bound, status], { owner }) => {
      const rest = await ownedBy(owner, { logoKey: 'old.png' });
      const bucket = bound ? fakeBucket() : null;

      const outcome = await post(owner, 'uploadLogo', rest, {
        fields: logo ? { logo } : {},
        bucket
      });

      expect(outcome).toMatchObject({ kind: 'fail', status });
      // With no bucket bound there is nothing to write to; the row is the proof.
      if (bucket) expect(bucket.calls).toEqual([]);
      expect((await rowOf(rest)).logoKey).toBe('old.png');
    }
  );

  test('removes the logo by clearing the row before deleting the object', async ({ owner }) => {
    const rest = await ownedBy(owner, { logoKey: 'old.png' });
    const seen: [string, string | null][] = [];
    const bucket = fakeBucket({
      watch: async (call) => seen.push([call, (await rowOf(rest)).logoKey])
    });

    const outcome = await post(owner, 'removeLogo', rest, { bucket });

    expect(outcome).toMatchObject({ kind: 'data', data: { removed: true } });
    expect(seen).toEqual([['delete:old.png', null]]);
  });
});
