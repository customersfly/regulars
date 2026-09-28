import { eq } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import { restaurant } from '$lib/server/db/schema';
import { testDb } from '../../../tests/support/db';
import { fakeBucket, uploadsPlatform, type FakeBucket } from '../../../tests/support/r2';
import { routeEvent, settle } from '../../../tests/support/requests';
import { makeRestaurant } from '../../../tests/support/seed';
import { test } from '../../../tests/support/test';
import { GET } from './+server';

// The address guest emails carry for the logo: it serves whatever the logo is
// now, never caches immutably, and a removed logo blanks rather than breaks.
// See docs/decisions.md, "Guest emails load the logo from /{slug}/logo".

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47];
const PIXEL_BYTES = 68;

/** `/{slug}/logo`, with `bucket` bound as the uploads bucket (none: unbound). */
async function fetchLogo(slug: string, bucket?: FakeBucket, headers?: Record<string, string>) {
  const event = await routeEvent('/[slug]/logo', {
    params: { slug },
    platform: bucket && uploadsPlatform(bucket),
    headers
  });
  return settle(() => GET(event as unknown as Parameters<typeof GET>[0]));
}

/** The response a settled GET answered with. */
function responseOf(outcome: Awaited<ReturnType<typeof fetchLogo>>): Response {
  if (outcome.kind !== 'response') throw new Error(`expected a response, got ${outcome.kind}`);
  return outcome.response;
}

const store = (bucket: FakeBucket, key: string) =>
  bucket.put(key, new Blob([`bytes-of-${key}`]), { httpMetadata: { contentType: 'image/webp' } });

async function setKey(restaurantId: string, logoKey: string | null) {
  const db = await testDb();
  await db.update(restaurant).set({ logoKey }).where(eq(restaurant.id, restaurantId));
}

async function expectPixel(res: Response) {
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toBe('image/png');
  expect(res.headers.get('cache-control')).toBe('public, no-cache');
  const bytes = new Uint8Array(await res.arrayBuffer());
  expect([...bytes.subarray(0, 4)]).toEqual(PNG_SIGNATURE);
  expect(bytes.length).toBe(PIXEL_BYTES);
}

describe('GET /[slug]/logo', () => {
  test('serves the current object, kept by clients but revalidated on every use', async ({
    db: _db
  }) => {
    const rest = await makeRestaurant({ logoKey: 'k1.webp' });
    const bucket = fakeBucket();
    await store(bucket, 'k1.webp');

    const res = responseOf(await fetchLogo(rest.slug, bucket));

    expect(res.status).toBe(200);
    expect(await res.text()).toBe('bytes-of-k1.webp');
    expect(res.headers.get('content-type')).toBe('image/webp');
    expect(res.headers.get('etag')).toBe('"k1.webp"');
    // Even a short max-age left the owner's own preview showing a replaced logo.
    expect(res.headers.get('cache-control')).toBe('public, no-cache');
    expect(bucket.reads).toEqual([{ key: 'k1.webp', options: undefined }]);
  });

  test('answers 304 without a body when the client already has this version', async ({
    db: _db
  }) => {
    // R2 itself evaluates the condition; a weak validator is the same question.
    const rest = await makeRestaurant({ logoKey: 'k1.webp' });
    const bucket = fakeBucket();
    await store(bucket, 'k1.webp');

    for (const validator of ['"k1.webp"', 'W/"k1.webp"']) {
      const res = responseOf(await fetchLogo(rest.slug, bucket, { 'if-none-match': validator }));
      expect(res.status, validator).toBe(304);
      expect(res.headers.get('etag')).toBe('"k1.webp"');
    }
    expect(bucket.reads.map((read) => read.options)).toEqual([
      { onlyIf: { etagDoesNotMatch: 'k1.webp' } },
      { onlyIf: { etagDoesNotMatch: 'k1.webp' } }
    ]);
  });

  test('serves a transparent pixel, not a 404, once the logo has been removed', async ({
    db: _db
  }) => {
    // Sent mail still has an <img> in its masthead. No bucket at all: the pixel needs none.
    const rest = await makeRestaurant({ logoKey: null });

    await expectPixel(responseOf(await fetchLogo(rest.slug)));
  });

  test('is a 404 for a slug that is nobody', async ({ db: _db }) => {
    expect(await fetchLogo('no-such-place')).toMatchObject({ kind: 'error', status: 404 });
  });

  test('is a 404 when the row points at an object that is gone, read once', async ({ db: _db }) => {
    const rest = await makeRestaurant({ logoKey: 'vanished.png' });
    const bucket = fakeBucket();

    expect(await fetchLogo(rest.slug, bucket)).toMatchObject({ kind: 'error', status: 404 });
    // Re-read the row, found the same key, and did not try the bucket twice.
    expect(bucket.reads).toHaveLength(1);
  });

  test('reports an unbound bucket rather than pretending, when there is a logo', async ({
    db: _db
  }) => {
    const rest = await makeRestaurant({ logoKey: 'k1.webp' });

    expect(await fetchLogo(rest.slug)).toMatchObject({ kind: 'error', status: 500 });
  });

  // Regression d9a5d09a: a replace (put new, point the row, delete old) or a
  // remove landing between the row read and the object read was a 404.
  describe('a replace or remove landing mid-request', () => {
    test('follows a replace to the new object, carrying the conditional request', async ({
      db: _db
    }) => {
      const rest = await makeRestaurant({ logoKey: 'old.png' });
      const bucket = fakeBucket({
        onGet: async (key) => {
          if (key !== 'old.png') return;
          await store(bucket, 'new.png');
          await setKey(rest.id, 'new.png');
          await bucket.delete('old.png');
        }
      });
      await store(bucket, 'old.png');

      // The client's copy is of the old logo, so its etag cannot match the new object.
      const res = responseOf(await fetchLogo(rest.slug, bucket, { 'if-none-match': '"old.png"' }));

      expect(res.status).toBe(200);
      expect(await res.text()).toBe('bytes-of-new.png');
      expect(res.headers.get('etag')).toBe('"new.png"');
      const conditional = { onlyIf: { etagDoesNotMatch: 'old.png' } };
      expect(bucket.reads).toEqual([
        { key: 'old.png', options: conditional },
        { key: 'new.png', options: conditional }
      ]);
    });

    test('serves the pixel when the logo was removed mid-request', async ({ db: _db }) => {
      const rest = await makeRestaurant({ logoKey: 'old.png' });
      const bucket = fakeBucket({
        onGet: async (key) => {
          await setKey(rest.id, null);
          await bucket.delete(key);
        }
      });
      await store(bucket, 'old.png');

      await expectPixel(responseOf(await fetchLogo(rest.slug, bucket)));
      expect(bucket.reads).toHaveLength(1);
    });

    test('retries at most once: a key that changes twice is a 404, not a loop', async ({
      db: _db
    }) => {
      const rest = await makeRestaurant({ logoKey: 'k1.png' });
      const bucket = fakeBucket({
        onGet: () => setKey(rest.id, `k${bucket.reads.length + 1}.png`)
      });

      expect(await fetchLogo(rest.slug, bucket)).toMatchObject({ kind: 'error', status: 404 });
      expect(bucket.reads).toHaveLength(2);
    });
  });
});
