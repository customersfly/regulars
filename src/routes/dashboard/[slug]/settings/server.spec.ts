import { describe, expect } from 'vitest';
import { restaurant, type Restaurant } from '#lib/server/db/schema.js';
import { findRow } from '../../../../tests/support/db';
import { bindUploads, fakeBucket } from '../../../../tests/support/r2';
import { remote, routeEvent } from '../../../../tests/support/requests';
import { makeMember, makeRestaurant } from '../../../../tests/support/seed';
import { test } from '../../../../tests/support/test';
import { load } from './+page.server';
import {
  removeLogo,
  saveAccent,
  saveContactEmail,
  saveOrderingUrl,
  uploadLogo
} from './settings.remote';

// The logo's replace order is store-new, point-row, delete-old; the bucket's
// `watch` reads the row as each write found it. Who may call these forms is
// `ownerRestaurant`'s table in access.spec.ts.

type Owner = { id: string };

/** A restaurant `owner` is a member of. */
async function ownedBy(owner: Owner, over: Parameters<typeof makeRestaurant>[0] = {}) {
  const rest = await makeRestaurant(over);
  await makeMember(owner.id, rest.id);
  return rest;
}

const rowOf = (rest: Restaurant) => findRow(restaurant, rest.id);

const pngFile = () => new File([new Uint8Array(16)], 'logo.png', { type: 'image/png' });

describe('/dashboard/[slug]/settings', () => {
  test('hands the page the owner’s own fields, a missing reply address as an empty string', async ({
    owner
  }) => {
    const rest = await ownedBy(owner, { contactEmail: null });
    const event = await routeEvent('/dashboard/[slug]/settings', {
      user: owner,
      params: { slug: rest.slug }
    });

    const data = await load(event as unknown as Parameters<typeof load>[0]);

    expect(data).toMatchObject({
      orderingUrl: rest.orderingUrl,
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

    const outcome = await remote(
      saveOrderingUrl,
      { slug: rest.slug, orderingUrl },
      { user: owner }
    );

    if (result === 'saved') {
      expect(outcome).toMatchObject({ kind: 'data', data: { saved: true } });
      expect((await rowOf(rest)).orderingUrl).toBe(orderingUrl || null);
    } else {
      expect(outcome).toMatchObject({ kind: 'invalid', issues: [{ path: ['orderingUrl'] }] });
      expect((await rowOf(rest)).orderingUrl).toBe(rest.orderingUrl);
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

    const outcome = await remote(
      saveContactEmail,
      { slug: rest.slug, contactEmail },
      { user: owner }
    );

    expect(outcome).toMatchObject({
      kind: 'data',
      data: { saved: true, cleared: stored === null }
    });
    expect((await rowOf(rest)).contactEmail).toBe(stored);
  });

  test('rejects a reply address that is not one, and keeps the stored value', async ({ owner }) => {
    const rest = await ownedBy(owner, { contactEmail: 'old@bella.test' });

    const outcome = await remote(
      saveContactEmail,
      { slug: rest.slug, contactEmail: 'not-an-address' },
      { user: owner }
    );

    expect(outcome).toMatchObject({ kind: 'invalid', issues: [{ path: ['contactEmail'] }] });
    expect((await rowOf(rest)).contactEmail).toBe('old@bella.test');
  });

  test('stores a known ink, and stores the house amber as no choice at all', async ({ owner }) => {
    const rest = await ownedBy(owner);

    const navy = await remote(saveAccent, { slug: rest.slug, accent: 'navy' }, { user: owner });
    const storedNavy = (await rowOf(rest)).accent;
    // "Never chose" and "chose the default" are one state.
    await remote(saveAccent, { slug: rest.slug, accent: 'amber' }, { user: owner });

    expect(navy).toMatchObject({ kind: 'data', data: { saved: true } });
    expect(storedNavy).toBe('navy');
    expect((await rowOf(rest)).accent).toBeNull();
  });

  test('refuses a colour that is not on the measured list, and keeps the stored one', async ({
    owner
  }) => {
    const rest = await ownedBy(owner, { accent: 'forest' });

    const outcome = await remote(
      saveAccent,
      { slug: rest.slug, accent: '#ff00ff' },
      { user: owner }
    );

    expect(outcome).toMatchObject({
      kind: 'invalid',
      issues: [{ path: ['accent'], message: 'Please choose one of the inks shown.' }]
    });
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

    bindUploads(bucket);
    const outcome = await remote(uploadLogo, { slug: rest.slug, logo: pngFile() }, { user: owner });

    const key = (await rowOf(rest)).logoKey;
    expect(outcome).toMatchObject({ kind: 'data', data: { uploaded: true } });
    expect(key).toMatch(/\.png$/);
    expect(seen).toEqual([
      [`put:${key}`, 'old.png'],
      ['delete:old.png', key]
    ]);
    expect(bucket.store.get(key!)?.contentType).toBe('image/png');
  });

  // An empty file input posts nothing, so "no file" is a missing field.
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

      bindUploads(bucket);
      const outcome = await remote(uploadLogo, { slug: rest.slug, logo }, { user: owner });

      expect(outcome).toMatchObject({ kind: 'invalid', issues: [{ path }] });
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

    bindUploads(bucket);
    const outcome = await remote(removeLogo, { slug: rest.slug }, { user: owner });

    expect(outcome).toMatchObject({ kind: 'data', data: { removed: true } });
    expect(seen).toEqual([['delete:old.png', null]]);
  });

  test('counts a logo already gone as removed, touching no bucket', async ({ owner }) => {
    const rest = await ownedBy(owner, { logoKey: null });
    const bucket = fakeBucket();

    bindUploads(bucket);
    const outcome = await remote(removeLogo, { slug: rest.slug }, { user: owner });

    expect(outcome).toMatchObject({ kind: 'data', data: { removed: true } });
    expect(bucket.calls).toEqual([]);
  });
});
