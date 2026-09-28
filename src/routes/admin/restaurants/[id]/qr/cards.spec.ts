import { describe, expect } from 'vitest';
import { restaurant } from '$lib/server/db/schema';
import { findPartner } from '$lib/server/partners';
import { ORIGIN } from '../../../../../tests/support/clock';
import { findRow } from '../../../../../tests/support/db';
import {
  fakeBucket,
  PDF_TEXT,
  pdfFile,
  uploadsPlatform,
  type FakeBucket
} from '../../../../../tests/support/r2';
import { routeEvent, settle } from '../../../../../tests/support/requests';
import { makePartner, makeRestaurant, makeWelcome } from '../../../../../tests/support/seed';
import { test } from '../../../../../tests/support/test';
import { actions, load } from './+page.server';
import { actions as partnerActions, load as partnerLoad } from './partners/[key]/+page.server';

/**
 * The QR page and one partner code's page: the prompts an admin hands to a
 * designer, the printable cards they upload, and the partner codes. A card
 * follows `replaceUpload`'s order, store-new, point-row, delete-old, and the
 * bucket's `watch` reads the row as each write found it.
 */

const QR = '/admin/restaurants/[id]/qr';
const PARTNER = '/admin/restaurants/[id]/qr/partners/[key]';

interface Posted {
  fields?: Record<string, string | File>;
  bucket?: FakeBucket | null;
}

const eventOn = (route: string, admin: unknown, params: Record<string, string>, opts: Posted) =>
  routeEvent(route, {
    user: admin,
    params,
    fields: opts.fields,
    platform: opts.bucket === null ? undefined : uploadsPlatform(opts.bucket ?? fakeBucket())
  });

type Page = { signupUrl: string; qrSvg: string; prompt: string | null };

async function page(admin: unknown, id: string, key?: string): Promise<Page> {
  if (key === undefined) {
    const event = await eventOn(QR, admin, { id }, {});
    return (await load(event as unknown as Parameters<typeof load>[0])) as Page;
  }
  const event = await eventOn(PARTNER, admin, { id, key }, {});
  return (await partnerLoad(event as unknown as Parameters<typeof partnerLoad>[0])) as Page;
}

async function onQr(admin: unknown, action: keyof typeof actions, id: string, opts: Posted = {}) {
  const event = await eventOn(QR, admin, { id }, opts);
  return settle(() =>
    actions[action](event as unknown as Parameters<typeof actions.addPartner>[0])
  );
}

async function onPartner(
  admin: unknown,
  action: keyof typeof partnerActions,
  params: { id: string; key: string },
  opts: Posted = {}
) {
  const event = await eventOn(PARTNER, admin, params, opts);
  return settle(() =>
    partnerActions[action](event as unknown as Parameters<typeof partnerActions.uploadPdf>[0])
  );
}

const cardKeyOf = async (id: string) => (await findRow(restaurant, id)).qrPdfKey;

describe('the card prompts', () => {
  // Regression, e15ae06e: the signup page 500s without a welcome campaign, so a
  // card printed then would advertise a gift nobody can claim. The QR stays.
  test.for([
    ['the table card', undefined],
    ['a partner’s window card', 'barber']
  ] as const)(
    'withholds the prompt for %s until there is a welcome',
    async ([, key], { admin }) => {
      const rest = await makeRestaurant();
      await makePartner(rest.id, { key: 'barber' });

      const before = await page(admin, rest.id, key);
      await makeWelcome(rest.id);
      const after = await page(admin, rest.id, key);

      expect(before.prompt).toBeNull();
      expect(before.qrSvg).toContain('<svg');
      expect(after.signupUrl).toBe(`${ORIGIN}/${rest.slug}/vip${key ? `?via=${key}` : ''}`);
      expect(after.prompt).toContain(after.signupUrl);
    }
  );
});

describe('the table card', () => {
  test('replaces the card: stores the new file, points the row at it, then deletes the old one', async ({
    admin
  }) => {
    const rest = await makeRestaurant();
    const seen: [string, string | null][] = [];
    const bucket = fakeBucket({
      watch: async (call) => seen.push([call, await cardKeyOf(rest.id)])
    });

    await onQr(admin, 'uploadPdf', rest.id, { fields: { pdf: pdfFile() }, bucket });
    const first = await cardKeyOf(rest.id);
    const outcome = await onQr(admin, 'uploadPdf', rest.id, { fields: { pdf: pdfFile() }, bucket });
    const second = await cardKeyOf(rest.id);

    expect(outcome).toMatchObject({ kind: 'data', data: { pdfSaved: true } });
    expect(second).not.toBe(first);
    // A failure part-way can orphan an object but never leave the row naming a deleted one.
    expect(seen).toEqual([
      [`put:${first}`, null],
      [`put:${second}`, first],
      [`delete:${first}`, second]
    ]);
    expect(bucket.store.get(second!)).toMatchObject({ contentType: 'application/pdf' });
    expect(new TextDecoder().decode(bucket.store.get(second!)?.bytes)).toBe(PDF_TEXT);
  });

  test.for([
    [
      'a file that is not a PDF',
      400,
      new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'card.pdf', { type: 'application/pdf' }),
      fakeBucket
    ],
    ['any card while the bucket is not bound', 500, pdfFile(), () => null]
  ] as const)('refuses %s, writing nothing', async ([, status, pdf, bucketOf], { admin }) => {
    const rest = await makeRestaurant();
    const bucket = bucketOf();

    const outcome = await onQr(admin, 'uploadPdf', rest.id, { fields: { pdf }, bucket });

    expect(outcome).toMatchObject({
      kind: 'fail',
      status,
      data: { pdfMessage: expect.any(String) }
    });
    expect(bucket?.calls ?? []).toEqual([]);
    expect(await cardKeyOf(rest.id)).toBeNull();
  });

  test('removes the card by clearing the row before deleting the object', async ({ admin }) => {
    const rest = await makeRestaurant({ qrPdfKey: 'qr-pdf-old.pdf', qrPdfUploadedAt: new Date() });
    const seen: [string, string | null][] = [];
    const bucket = fakeBucket({
      watch: async (call) => seen.push([call, await cardKeyOf(rest.id)])
    });

    const outcome = await onQr(admin, 'removePdf', rest.id, { bucket });

    expect(outcome).toMatchObject({ kind: 'data', data: { pdfRemoved: true } });
    expect(seen).toEqual([['delete:qr-pdf-old.pdf', null]]);
    expect((await findRow(restaurant, rest.id)).qrPdfUploadedAt).toBeNull();
  });
});

describe('partner codes', () => {
  test('adds a partner with its key normalised, listed with its own signup URL', async ({
    admin
  }) => {
    const rest = await makeRestaurant();

    const outcome = await onQr(admin, 'addPartner', rest.id, {
      fields: { name: 'Main Street Barber', key: 'Main-Street' }
    });
    const listed = (await page(admin, rest.id)) as Page & { partners: { url: string }[] };

    expect(outcome).toMatchObject({ kind: 'data', data: { partnerAdded: 'Main Street Barber' } });
    expect((await findPartner(rest.id, 'main-street'))?.name).toBe('Main Street Barber');
    expect(listed.partners).toMatchObject([
      { key: 'main-street', url: `${ORIGIN}/${rest.slug}/vip?via=main-street` }
    ]);
  });

  test.for([
    ['a malformed key', { name: 'Gym', key: 'no spaces here' }, 400],
    ['a missing name', { name: '  ', key: 'gym' }, 400],
    ['a key this restaurant already has', { name: 'Another', key: 'taken' }, 409]
  ] as const)('refuses %s, creating nothing', async ([, fields, status], { db, admin }) => {
    const rest = await makeRestaurant();
    await makePartner(rest.id, { key: 'taken', name: 'First' });

    const outcome = await onQr(admin, 'addPartner', rest.id, { fields });

    expect(outcome).toMatchObject({ kind: 'fail', status });
    expect(await db.query.partner.findMany()).toMatchObject([{ key: 'taken', name: 'First' }]);
  });

  test('retires and restores by key, inside this restaurant only', async ({ admin }) => {
    const mine = await makeRestaurant();
    const theirs = await makeRestaurant();
    await makePartner(theirs.id, { key: 'gym' });
    await makePartner(mine.id, { key: 'barber', name: 'Main Street Barber' });

    const foreign = await onQr(admin, 'retirePartner', mine.id, { fields: { key: 'gym' } });
    const retired = await onQr(admin, 'retirePartner', mine.id, { fields: { key: 'barber' } });
    const whileRetired = (await findPartner(mine.id, 'barber'))?.retiredAt;
    const restored = await onQr(admin, 'restorePartner', mine.id, { fields: { key: 'barber' } });

    expect(foreign).toMatchObject({ kind: 'fail', status: 404 });
    expect((await findPartner(theirs.id, 'gym'))?.retiredAt).toBeNull();
    expect(retired).toMatchObject({ kind: 'data', data: { partnerRetired: 'Main Street Barber' } });
    expect(whileRetired).toBeInstanceOf(Date);
    expect(restored).toMatchObject({
      kind: 'data',
      data: { partnerRestored: 'Main Street Barber' }
    });
    expect((await findPartner(mine.id, 'barber'))?.retiredAt).toBeNull();
  });

  test('404s a partner page for a key that names no partner of this restaurant', async ({
    admin
  }) => {
    const rest = await makeRestaurant();
    await makePartner((await makeRestaurant()).id, { key: 'gym' });

    expect(await settle(() => page(admin, rest.id, 'gym'))).toMatchObject({
      kind: 'error',
      status: 404
    });
  });

  test('stores a partner’s window card on its own row, and removes it', async ({ admin }) => {
    const rest = await makeRestaurant({ qrPdfKey: null });
    await makePartner(rest.id, { key: 'barber' });
    const params = { id: rest.id, key: 'barber' };
    const bucket = fakeBucket();

    const saved = await onPartner(admin, 'uploadPdf', params, {
      fields: { pdf: pdfFile() },
      bucket
    });
    const stored = (await findPartner(rest.id, 'barber'))?.qrPdfKey;
    const removed = await onPartner(admin, 'removePdf', params, { bucket });

    expect(saved).toMatchObject({ kind: 'data', data: { pdfSaved: true } });
    expect(stored).toMatch(/^qr-pdf-.*\.pdf$/);
    expect(await cardKeyOf(rest.id)).toBeNull();
    expect(removed).toMatchObject({ kind: 'data', data: { pdfRemoved: true } });
    expect(bucket.calls).toEqual([`put:${stored}`, `delete:${stored}`]);
    expect(await findPartner(rest.id, 'barber')).toMatchObject({
      qrPdfKey: null,
      qrPdfUploadedAt: null
    });
  });
});
