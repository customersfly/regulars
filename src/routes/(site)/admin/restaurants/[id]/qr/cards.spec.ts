import { describe, expect } from 'vitest';
import { restaurant } from '#lib/server/db/schema.js';
import { findPartner } from '#lib/server/partners.js';
import { ORIGIN } from '../../../../../../tests/support/clock';
import { findRow } from '../../../../../../tests/support/db';
import {
  bindUploads,
  fakeBucket,
  PDF_TEXT,
  pdfFile,
  type FakeBucket
} from '../../../../../../tests/support/r2';
import { remote, routeEvent, settle } from '../../../../../../tests/support/requests';
import { makePartner, makeRestaurant, makeWelcome } from '../../../../../../tests/support/seed';
import { test } from '../../../../../../tests/support/test';
import { load } from './+page.server';
import * as qr from './qr.remote';
import { load as partnerLoad } from './partners/[key]/+page.server';
import * as partnerCard from './partners/[key]/partner.remote';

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

type Page = { signupUrl: string; qrSvg: string; prompt: string | null };

async function page(admin: unknown, id: string, key?: string): Promise<Page> {
  bindUploads();
  if (key === undefined) {
    const event = await routeEvent(QR, { user: admin, params: { id } });
    return (await load(event as unknown as Parameters<typeof load>[0])) as Page;
  }
  const event = await routeEvent(PARTNER, { user: admin, params: { id, key } });
  return (await partnerLoad(event as unknown as Parameters<typeof partnerLoad>[0])) as Page;
}

/** Submits the QR page's `form` from restaurant `id`'s page. */
function onQr(admin: unknown, form: keyof typeof qr, id: string, opts: Posted = {}) {
  bindUploads(opts.bucket);
  return remote(qr[form] as typeof qr.addPartner, opts.fields ?? {}, {
    user: admin,
    params: { id }
  });
}

/** Submits the partner page's `form` from that partner's page. */
function onPartner(
  admin: unknown,
  form: keyof typeof partnerCard,
  params: { id: string; key: string },
  opts: Posted = {}
) {
  bindUploads(opts.bucket);
  return remote(partnerCard[form] as typeof partnerCard.uploadPdf, opts.fields ?? {}, {
    user: admin,
    params
  });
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

    expect(outcome).toMatchObject({ kind: 'data', data: { uploaded: true } });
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

  // A file's problem is the field's; a storage problem is the form's as a whole.
  test.for([
    [
      'a file that is not a PDF',
      ['pdf'],
      new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'card.pdf', { type: 'application/pdf' }),
      fakeBucket
    ],
    ['any card while the bucket is not bound', [], pdfFile(), () => null]
  ] as const)('refuses %s, writing nothing', async ([, path, pdf, bucketOf], { admin }) => {
    const rest = await makeRestaurant();
    const bucket = bucketOf();

    const outcome = await onQr(admin, 'uploadPdf', rest.id, { fields: { pdf }, bucket });

    expect(outcome).toMatchObject({
      kind: 'invalid',
      issues: [{ path, message: expect.any(String) }]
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

    expect(outcome).toMatchObject({ kind: 'data', data: { removed: true } });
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

    expect(outcome).toMatchObject({ kind: 'data', data: { added: 'Main Street Barber' } });
    expect((await findPartner(rest.id, 'main-street'))?.name).toBe('Main Street Barber');
    expect(listed.partners).toMatchObject([
      { key: 'main-street', url: `${ORIGIN}/${rest.slug}/vip?via=main-street` }
    ]);
  });

  test.for([
    ['a malformed key', { name: 'Gym', key: 'no spaces here' }, 'key'],
    ['a missing name', { name: '  ', key: 'gym' }, 'name'],
    ['a key this restaurant already has', { name: 'Another', key: 'taken' }, 'key']
  ] as const)('refuses %s, creating nothing', async ([, fields, field], { db, admin }) => {
    const rest = await makeRestaurant();
    await makePartner(rest.id, { key: 'taken', name: 'First' });

    const outcome = await onQr(admin, 'addPartner', rest.id, { fields });

    expect(outcome).toMatchObject({ kind: 'invalid', issues: [{ path: [field] }] });
    expect(await db.query.partner.findMany()).toMatchObject([{ key: 'taken', name: 'First' }]);
  });

  test('retires and restores by key, inside this restaurant only', async ({ admin }) => {
    const mine = await makeRestaurant();
    const theirs = await makeRestaurant();
    await makePartner(theirs.id, { key: 'gym' });
    await makePartner(mine.id, { key: 'barber', name: 'Main Street Barber' });

    const foreign = await onQr(admin, 'retirePartner', mine.id, { fields: { id: 'gym' } });
    const retired = await onQr(admin, 'retirePartner', mine.id, { fields: { id: 'barber' } });
    const whileRetired = (await findPartner(mine.id, 'barber'))?.retiredAt;
    const restored = await onQr(admin, 'restorePartner', mine.id, { fields: { id: 'barber' } });

    expect(foreign).toMatchObject({ kind: 'invalid', issues: [{ path: [] }] });
    expect((await findPartner(theirs.id, 'gym'))?.retiredAt).toBeNull();
    expect(retired).toMatchObject({
      kind: 'data',
      data: { name: 'Main Street Barber', retired: true }
    });
    expect(whileRetired).toBeInstanceOf(Date);
    expect(restored).toMatchObject({
      kind: 'data',
      data: { name: 'Main Street Barber', retired: false }
    });
    expect((await findPartner(mine.id, 'barber'))?.retiredAt).toBeNull();
  });

  test('404s a partner page and its card for a key that names no partner of this restaurant', async ({
    admin
  }) => {
    const rest = await makeRestaurant();
    await makePartner((await makeRestaurant()).id, { key: 'gym' });
    const params = { id: rest.id, key: 'gym' };

    expect(await settle(() => page(admin, rest.id, 'gym'))).toMatchObject({
      kind: 'error',
      status: 404
    });
    expect(
      await onPartner(admin, 'uploadPdf', params, { fields: { pdf: pdfFile() } })
    ).toMatchObject({ kind: 'error', status: 404 });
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

    expect(saved).toMatchObject({ kind: 'data', data: { uploaded: true } });
    expect(stored).toMatch(/^qr-pdf-.*\.pdf$/);
    expect(await cardKeyOf(rest.id)).toBeNull();
    expect(removed).toMatchObject({ kind: 'data', data: { removed: true } });
    expect(bucket.calls).toEqual([`put:${stored}`, `delete:${stored}`]);
    expect(await findPartner(rest.id, 'barber')).toMatchObject({
      qrPdfKey: null,
      qrPdfUploadedAt: null
    });
  });
});

describe('the forms on these pages', () => {
  // The hook leaves remote calls alone, so each form authorizes itself.
  const FORMS = [
    ...Object.keys(qr).map((name) => [`the QR page's ${name}`, 'qr', name]),
    ...Object.keys(partnerCard).map((name) => [`the partner page's ${name}`, 'partner', name])
  ];

  test.for(FORMS)('send a signed-out call to %s to log in', async ([, page, name], { db: _db }) => {
    const rest = await makeRestaurant();
    await makePartner(rest.id, { key: 'barber' });
    const path = `/admin/restaurants/${rest.id}/qr`;
    const forms: Record<string, unknown> = page === 'qr' ? qr : partnerCard;

    const outcome = await remote(
      forms[name] as typeof qr.addPartner,
      {},
      {
        params: { id: rest.id, key: 'barber' },
        path
      }
    );

    expect(outcome).toEqual({
      kind: 'redirect',
      status: 302,
      location: `/login?redirect=${encodeURIComponent(path)}`
    });
  });
});
