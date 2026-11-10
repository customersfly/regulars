import { describe, expect } from 'vitest';
import { setPartnerRetired } from '#lib/server/partners.js';
import { qrPng, qrSvg } from '#lib/server/qr.js';
import { ORIGIN } from '../../../../tests/support/clock';
import { fakeBucket, PDF_TEXT, type FakeBucket } from '../../../../tests/support/r2';
import { bindBuckets } from '../../../../tests/support/cloudflare-workers';
import { routeEvent, settle, type Settled } from '../../../../tests/support/requests';
import { makeMember, makePartner, makeRestaurant, makeUser } from '../../../../tests/support/seed';
import { test } from '../../../../tests/support/test';
import { GET as signupQr } from './qr/+server';
import { GET as tableCard } from './qr/pdf/+server';
import { GET as partnerQr } from './qr/partners/[key]/+server';
import { GET as partnerCard } from './qr/partners/[key]/pdf/+server';

/**
 * The owner's printable downloads. An endpoint runs no parent load, so the
 * `restaurantOf` in each handler is its only guard for a GET: the hook lets a
 * GET through to the handler's own 404. The files themselves are `signupQrFile`
 * and `cardPdfFile` in `#lib/server/qr`.
 */

type Handler = (event: never) => Response | Promise<Response>;

const DOWNLOADS: Record<string, { route: string; GET: Handler }> = {
  'signup code': { route: '/dashboard/[slug]/qr', GET: signupQr },
  'table card': { route: '/dashboard/[slug]/qr/pdf', GET: tableCard },
  'partner code': { route: '/dashboard/[slug]/qr/partners/[key]', GET: partnerQr },
  'partner card': { route: '/dashboard/[slug]/qr/partners/[key]/pdf', GET: partnerCard }
};

type Download = keyof typeof DOWNLOADS;

interface Asked {
  slug: string;
  key?: string;
  query?: string;
  bucket?: FakeBucket;
  fallback?: FakeBucket;
}

async function download(user: unknown, which: Download, asked: Asked): Promise<Settled> {
  const { route, GET } = DOWNLOADS[which];
  const params = { slug: asked.slug, ...(asked.key ? { key: asked.key } : {}) };
  const path = route.replace(/\[(\w+)\]/g, (_, name: 'slug' | 'key') => params[name] ?? name);
  bindBuckets({ UPLOADS: asked.bucket ?? fakeBucket(), UPLOADS_FALLBACK: asked.fallback });
  const event = await routeEvent(route, { user, params, path: `${path}${asked.query ?? ''}` });
  return settle(() => GET(event as never));
}

/** The response a download answered, or a failure naming what it got instead. */
function served(outcome: Settled): Response {
  if (outcome.kind !== 'response') throw new Error(`expected a file, got ${outcome.kind}`);
  expect(outcome.status).toBe(200);
  return outcome.response;
}

const PDF = new TextEncoder().encode(PDF_TEXT);

/** Stores a card PDF under `key`, as an upload left it. */
const storeCard = (bucket: FakeBucket, key: string) =>
  bucket.put(key, PDF.buffer, { httpMetadata: { contentType: 'application/pdf' } });

describe('owner downloads', () => {
  // Regressions, f836bf0c and c58d165d: the preview's read-through decides where
  // the bytes come from, never who may have them.
  test.for(Object.keys(DOWNLOADS))(
    'still refuses a non-member the %s its members download, however the fallback would answer',
    async (which, { owner }) => {
      const fallback = fakeBucket();
      const theirs = await makeRestaurant({ qrPdfKey: 'qr-pdf-theirs.pdf' });
      await makePartner(theirs.id, { key: 'barber', qrPdfKey: 'qr-pdf-barber.pdf' });
      await storeCard(fallback, 'qr-pdf-theirs.pdf');
      await storeCard(fallback, 'qr-pdf-barber.pdf');
      await makeMember(owner.id, (await makeRestaurant()).id);
      const member = await makeUser();
      await makeMember(member.id, theirs.id);
      const asked = { slug: theirs.slug, key: 'barber', fallback };

      served(await download(member, which, asked));
      expect(await download(owner, which, asked)).toMatchObject({ kind: 'error', status: 404 });
    }
  );

  test('encodes the signup page on the origin the request came from', async ({ owner }) => {
    // Not an env var: a code downloaded from a preview has to point at that preview.
    const rest = await makeRestaurant();
    await makeMember(owner.id, rest.id);

    const res = served(await download(owner, 'signup code', { slug: rest.slug }));

    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('content-disposition')).toBe(
      `attachment; filename="${rest.slug}-signup-qr.png"`
    );
    // A real file, not a `data:` URI: Safari ignores `download` on those.
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(
      await qrPng(`${ORIGIN}/${rest.slug}/vip`)
    );
  });

  test('serves a partner’s code as SVG under ?format=svg, retired or not', async ({ admin }) => {
    // A retired code still credits its partner, so its file still downloads.
    const rest = await makeRestaurant();
    await makePartner(rest.id, { key: 'main-street-barber' });
    await setPartnerRetired(rest.id, 'main-street-barber', true);

    const res = served(
      await download(admin, 'partner code', {
        slug: rest.slug,
        key: 'main-street-barber',
        query: '?format=svg'
      })
    );

    expect(res.headers.get('content-type')).toBe('image/svg+xml; charset=utf-8');
    expect(res.headers.get('content-disposition')).toBe(
      `attachment; filename="${rest.slug}-main-street-barber-signup-qr.svg"`
    );
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(await res.text()).toBe(qrSvg(`${ORIGIN}/${rest.slug}/vip?via=main-street-barber`));
  });

  test.for([
    ['table card', 'table-card.pdf'],
    ['partner card', 'barber-card.pdf']
  ] as const)(
    'serves the stored %s, uncached and never sniffed',
    async ([which, filename], { owner }) => {
      const bucket = fakeBucket();
      const rest = await makeRestaurant({ qrPdfKey: 'qr-pdf-table.pdf' });
      await makePartner(rest.id, { key: 'barber', qrPdfKey: 'qr-pdf-barber.pdf' });
      await makeMember(owner.id, rest.id);
      await storeCard(bucket, 'qr-pdf-table.pdf');
      await storeCard(bucket, 'qr-pdf-barber.pdf');

      const res = served(await download(owner, which, { slug: rest.slug, key: 'barber', bucket }));

      expect(res.headers.get('content-type')).toBe('application/pdf');
      expect(res.headers.get('content-disposition')).toBe(
        `attachment; filename="${rest.slug}-${filename}"`
      );
      expect(res.headers.get('cache-control')).toBe('private, no-store');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(PDF);
    }
  );

  // Regression, f836bf0c: a preview's rows name objects only production's bucket holds.
  test('reads a card only production holds through, on a preview', async ({ owner }) => {
    const bucket = fakeBucket();
    const fallback = fakeBucket();
    const rest = await makeRestaurant({ qrPdfKey: 'qr-pdf-production.pdf' });
    await makeMember(owner.id, rest.id);
    await storeCard(fallback, 'qr-pdf-production.pdf');
    const fallbackBefore = [...fallback.calls];

    const res = served(await download(owner, 'table card', { slug: rest.slug, bucket, fallback }));

    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PDF);
    // Read, never written, in either bucket.
    expect(bucket.calls).toEqual([]);
    expect(fallback.calls).toEqual(fallbackBefore);
  });

  test.for([
    ['a table card never made', 'table card', null],
    ['a table card gone from storage', 'table card', 'qr-pdf-vanished.pdf'],
    ['a partner key of another restaurant', 'partner code', null]
  ] as const)('404s %s', async ([, which, cardKey], { owner }) => {
    const rest = await makeRestaurant({ qrPdfKey: cardKey });
    await makeMember(owner.id, rest.id);
    await makePartner((await makeRestaurant()).id, { key: 'gym' });

    expect(await download(owner, which, { slug: rest.slug, key: 'gym' })).toMatchObject({
      kind: 'error',
      status: 404
    });
  });
});
