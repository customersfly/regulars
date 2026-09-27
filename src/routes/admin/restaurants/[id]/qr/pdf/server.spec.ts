import { beforeEach, describe, expect, it } from 'vitest';
import { routeEvent } from '../../../../../../tests/support/requests';
import { resetDb } from '../../../../../../tests/support/db';
import { thrownBy } from '../../../../../../tests/support/thrown';
import { fakeBucket, PDF_TEXT, type FakeBucket } from '../../../../../../tests/support/r2';
import { makeRestaurant, makeUser } from '../../../../../../tests/support/seed';
import { GET } from './+server';

/**
 * The uploaded PDF's download. Addressed by restaurant while the content is
 * replaceable, which is why `no-store` matters here — a cached copy would
 * outlive a replace the way /logos/[key] objects never do.
 */

const eventFor = async (id: string, bucket: FakeBucket | null, fallback?: FakeBucket) =>
  ({
    ...(await routeEvent('/admin/restaurants/[id]/qr/pdf', {
      user: await makeUser({ role: 'admin' }),
      params: { id }
    })),
    platform: bucket === null ? undefined : { env: { UPLOADS: bucket, UPLOADS_FALLBACK: fallback } }
  }) as unknown as Parameters<typeof GET>[0];

const BODY = new TextEncoder().encode(PDF_TEXT);

async function restWithPdf(bucket: FakeBucket, key = 'qr-pdf-test.pdf') {
  const rest = await makeRestaurant({ qrPdfKey: key, qrPdfUploadedAt: new Date() });
  await bucket.put(key, BODY, { httpMetadata: { contentType: 'application/pdf' } });
  return rest;
}

describe('GET /admin/restaurants/[id]/qr/pdf', () => {
  beforeEach(resetDb);

  it('serves the stored bytes under the name the owner downloads them by', async () => {
    const bucket = fakeBucket();
    const rest = await restWithPdf(bucket);

    const res = await GET(await eventFor(rest.id, bucket));

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toBe(
      `attachment; filename="${rest.slug}-table-card.pdf"`
    );
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(BODY);
  });

  it('404s when no PDF has been uploaded', async () => {
    const rest = await makeRestaurant();
    const thrown = await thrownBy(async () => GET(await eventFor(rest.id, fakeBucket())));
    expect(thrown?.status).toBe(404);
  });

  it('404s when the row points at an object that is gone', async () => {
    const bucket = fakeBucket();
    const rest = await makeRestaurant({ qrPdfKey: 'qr-pdf-vanished.pdf' });
    const thrown = await thrownBy(async () => GET(await eventFor(rest.id, bucket)));
    expect(thrown?.status).toBe(404);
  });

  it('404s for a restaurant that does not exist', async () => {
    const thrown = await thrownBy(async () => GET(await eventFor('no-such-id', fakeBucket())));
    expect(thrown?.status).toBe(404);
  });

  it('fails plainly when the bucket is not bound', async () => {
    const bucket = fakeBucket();
    const rest = await restWithPdf(bucket);
    const thrown = await thrownBy(async () => GET(await eventFor(rest.id, null)));
    expect(thrown?.status).toBe(500);
  });

  it('serves a card only production holds, on a preview', async () => {
    // A preview's database is a Neon branch of production, so this row is
    // production's and its object was never in the preview's own bucket.
    // Without the read-through the admin page's download 404s for every
    // restaurant provisioned before the branch was cut.
    const bucket = fakeBucket();
    const fallback = fakeBucket();
    const rest = await restWithPdf(fallback, 'qr-pdf-production.pdf');

    const res = await GET(await eventFor(rest.id, bucket, fallback));

    expect(res.status).toBe(200);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(BODY);
    // Reading production's copy never writes to it.
    expect(fallback.calls).toEqual(['put:qr-pdf-production.pdf']);
  });
});
