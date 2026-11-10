import { describe, expect } from 'vitest';
import { restaurant, type Restaurant } from '#lib/server/db/schema.js';
import { findRow } from '../../../../../tests/support/db';
import { bindUploads, fakeBucket, type FakeBucket } from '../../../../../tests/support/r2';
import { remote, routeEvent } from '../../../../../tests/support/requests';
import { makeMember, makeRestaurant } from '../../../../../tests/support/seed';
import { test } from '../../../../../tests/support/test';
import { load } from './+page.server';
import * as forms from './settings.remote';

// The logo's replace order is store-new, point-row, delete-old; the bucket's
// `watch` reads the row as each write found it.

type Owner = { id: string };
type Form = keyof typeof forms;

/** A restaurant `owner` is a member of. */
async function ownedBy(owner: Owner, over: Parameters<typeof makeRestaurant>[0] = {}) {
  const rest = await makeRestaurant(over);
  await makeMember(owner.id, rest.id);
  return rest;
}

const pagePath = (rest: Restaurant) => `/dashboard/${rest.slug}/settings`;

/** Submits `form` from `rest`'s settings page as `user` (signed out without one). */
function post(
  user: Owner | undefined,
  form: Form,
  rest: Restaurant,
  opts: { input?: Record<string, string | File>; bucket?: FakeBucket | null } = {}
) {
  bindUploads(opts.bucket);
  // One signature for six forms: each takes the object Kit would build from its fields.
  const fn = forms[form] as typeof forms.saveAccent;
  return remote(fn, opts.input ?? {}, {
    user,
    params: { slug: rest.slug },
    path: pagePath(rest)
  });
}

/** The refusal of one field. */
const refused = (field: string) => ({
  kind: 'invalid',
  issues: [expect.objectContaining({ path: [field] })]
});

const rowOf = (rest: Restaurant) => findRow(restaurant, rest.id);

const pngFile = () => new File([new Uint8Array(16)], 'logo.png', { type: 'image/png' });

/** A submission each form would accept from a member. */
const ACCEPTED: [Form, Record<string, string | File>][] = [
  ['saveOrderingUrl', { orderingUrl: 'https://order.new.test/menu' }],
  ['saveOrderingPhone', { orderingPhone: '(617) 555-0142' }],
  ['saveContactEmail', { contactEmail: 'new@bella.test' }],
  ['saveAccent', { accent: 'navy' }],
  ['saveLogo', { action: 'upload', logo: pngFile() }],
  ['saveLogo', { action: 'remove' }]
];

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

  // The hook leaves remote calls alone, so each form checks the page's restaurant itself.
  test.for(ACCEPTED)(
    '%s sends a signed-out caller to log in, changing nothing',
    async ([form, input], { db }) => {
      void db;
      const rest = await makeRestaurant({ logoKey: 'old.png' });

      const outcome = await post(undefined, form, rest, { input, bucket: fakeBucket() });

      expect(outcome).toMatchObject({
        kind: 'redirect',
        location: `/login?redirect=${encodeURIComponent(pagePath(rest))}`
      });
      expect(await rowOf(rest)).toEqual(rest);
    }
  );

  test.for(ACCEPTED)(
    '%s refuses an owner of another restaurant with a 404, changing nothing',
    async ([form, input], { owner }) => {
      await ownedBy(owner);
      const theirs = await makeRestaurant({ logoKey: 'old.png' });

      const outcome = await post(owner, form, theirs, { input, bucket: fakeBucket() });

      expect(outcome).toMatchObject({ kind: 'error', status: 404 });
      expect(await rowOf(theirs)).toEqual(theirs);
    }
  );

  // Validation matches the admin form: required with an online door and no phone behind it,
  // absolute http(s) when given.
  test.for([
    ['saves a new ordering site', 'online', null, 'https://order.new.test/menu', 'saved'],
    ['refuses an empty ordering site while offers open online', 'both', null, '', 'refused'],
    [
      'refuses an ordering site that is not a full http(s) address',
      'online',
      null,
      'order.new.test',
      'refused'
    ],
    ['lets an in-store-only restaurant clear its ordering site', 'in-store', null, '', 'saved'],
    [
      'lets a restaurant with a phone for orders clear its ordering site',
      'online',
      '+16175550142',
      '',
      'saved'
    ]
  ] as const)('%s', async ([, redemption, orderingPhone, orderingUrl, result], { owner }) => {
    const rest = await ownedBy(owner, { redemption, orderingPhone });

    const outcome = await post(owner, 'saveOrderingUrl', rest, { input: { orderingUrl } });

    if (result === 'saved') {
      expect(outcome).toMatchObject({ kind: 'data', data: { cleared: orderingUrl === '' } });
      expect((await rowOf(rest)).orderingUrl).toBe(orderingUrl || null);
    } else {
      expect(outcome).toMatchObject(refused('orderingUrl'));
      expect((await rowOf(rest)).orderingUrl).toBe(rest.orderingUrl);
    }
  });

  // Clearing is a save unless the number is the only way to order; a number that will not dial is refused.
  test.for([
    ['stores the phone for orders as E.164', '(617) 555-0142', true, '+16175550142', 'saved'],
    [
      'refuses a number that will not dial, keeping the stored one',
      '555-0142',
      true,
      null,
      'refused'
    ],
    ['lets the owner clear the number, and says so', '  ', true, null, 'saved'],
    ['keeps the number while it is the only way to order', '  ', false, null, 'refused']
  ] as const)('%s', async ([, orderingPhone, hasSite, stored, result], { owner }) => {
    const rest = await ownedBy(owner, {
      orderingPhone: '+16175550100',
      orderingUrl: hasSite ? 'https://order.testaurant.test' : null
    });

    const outcome = await post(owner, 'saveOrderingPhone', rest, { input: { orderingPhone } });

    if (result === 'saved') {
      expect(outcome).toMatchObject({ kind: 'data', data: { cleared: stored === null } });
      expect((await rowOf(rest)).orderingPhone).toBe(stored);
    } else {
      expect(outcome).toMatchObject(refused('orderingPhone'));
      expect((await rowOf(rest)).orderingPhone).toBe('+16175550100');
    }
  });

  // The address comes back with the result: the page says "replies now go to" it, or "reach nobody".
  test.for([
    [
      'points guest replies at a new address, lower-cased',
      '  Hello@Bella.TEST ',
      'hello@bella.test'
    ],
    ['lets the owner clear the reply address, and says so', '   ', null]
  ] as const)('%s', async ([, contactEmail, stored], { owner }) => {
    const rest = await ownedBy(owner, { contactEmail: 'old@bella.test' });

    const outcome = await post(owner, 'saveContactEmail', rest, { input: { contactEmail } });

    expect(outcome).toMatchObject({ kind: 'data', data: { address: stored ?? '' } });
    expect((await rowOf(rest)).contactEmail).toBe(stored);
  });

  test('rejects a reply address that is not one, and keeps the stored value', async ({ owner }) => {
    const rest = await ownedBy(owner, { contactEmail: 'old@bella.test' });

    const outcome = await post(owner, 'saveContactEmail', rest, {
      input: { contactEmail: 'not-an-address' }
    });

    expect(outcome).toMatchObject(refused('contactEmail'));
    expect((await rowOf(rest)).contactEmail).toBe('old@bella.test');
  });

  test('stores a known ink, and stores the house amber as no choice at all', async ({ owner }) => {
    const rest = await ownedBy(owner);

    const navy = await post(owner, 'saveAccent', rest, { input: { accent: 'navy' } });
    const storedNavy = (await rowOf(rest)).accent;
    // "Never chose" and "chose the default" are one state.
    await post(owner, 'saveAccent', rest, { input: { accent: 'amber' } });

    expect(navy).toMatchObject({ kind: 'data', data: { saved: true } });
    expect(storedNavy).toBe('navy');
    expect((await rowOf(rest)).accent).toBeNull();
  });

  test('refuses a colour that is not on the measured list, and keeps the stored one', async ({
    owner
  }) => {
    const rest = await ownedBy(owner, { accent: 'forest' });

    const outcome = await post(owner, 'saveAccent', rest, { input: { accent: '#ff00ff' } });

    expect(outcome).toMatchObject(refused('accent'));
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

    const outcome = await post(owner, 'saveLogo', rest, {
      input: { action: 'upload', logo: pngFile() },
      bucket
    });

    const key = (await rowOf(rest)).logoKey;
    expect(outcome).toMatchObject({ kind: 'data', data: { uploaded: true } });
    expect(key).toMatch(/\.png$/);
    expect(seen).toEqual([
      [`put:${key}`, 'old.png'],
      ['delete:old.png', key]
    ]);
    expect(bucket.store.get(key!)?.contentType).toBe('image/png');
  });

  // A field's problem sits on `logo`; a missing bucket is the form's as a whole.
  test.for([
    [
      'a logo that is not a raster image',
      new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' }),
      true,
      ['logo']
    ],
    ['an upload with no file', undefined, true, ['logo']],
    ['a logo while the bucket is not bound', pngFile(), false, []]
  ] as const)(
    'refuses %s, leaving the logo as it was',
    async ([, logo, bound, path], { owner }) => {
      const rest = await ownedBy(owner, { logoKey: 'old.png' });
      const bucket = bound ? fakeBucket() : null;

      const outcome = await post(owner, 'saveLogo', rest, {
        // An empty file input is left out of what Kit builds.
        input: { action: 'upload', ...(logo ? { logo } : {}) },
        bucket
      });

      expect(outcome).toMatchObject({
        kind: 'invalid',
        issues: [expect.objectContaining({ path })]
      });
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

    const outcome = await post(owner, 'saveLogo', rest, { input: { action: 'remove' }, bucket });

    expect(outcome).toMatchObject({ kind: 'data', data: { removed: true } });
    expect(seen).toEqual([['delete:old.png', null]]);
  });
});
