import { beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { resetDb } from '../../../tests/support/db';
import { makeRestaurant } from '../../../tests/support/seed';
import { GET } from './+server';

/**
 * The address guest emails carry for the logo. What is being held here is the
 * contract that makes it safe to put in mail that outlives the object: it
 * names the restaurant, it serves whatever the logo is *now*, it caches for a
 * while but never immutably, and a removed logo blanks rather than breaks.
 */

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47];

function fakeObject(body: string, etag = 'abc123') {
  return {
    body: new Blob([body]).stream(),
    httpEtag: `"${etag}"`,
    httpMetadata: { contentType: 'image/webp' }
  };
}

function eventFor(
  slug: string,
  opts: { bucket?: { get: ReturnType<typeof vi.fn> } | null; headers?: Record<string, string> } = {}
) {
  const platform = opts.bucket === null ? undefined : { env: { UPLOADS: opts.bucket } };
  return {
    params: { slug },
    platform,
    request: new Request(`https://test.local/${slug}/logo`, { headers: opts.headers })
  } as unknown as Parameters<typeof GET>[0];
}

async function thrownBy(fn: () => unknown) {
  try {
    await fn();
    return null;
  } catch (e) {
    return e as { status?: number };
  }
}

describe('GET /[slug]/logo', () => {
  beforeEach(resetDb);

  it('serves the current object, kept by clients but revalidated on every use', async () => {
    const rest = await makeRestaurant({ logoKey: 'k1.webp' });
    const bucket = { get: vi.fn(async () => fakeObject('webp-bytes')) };

    const res = await GET(eventFor(rest.slug, { bucket }));

    expect(res.status).toBe(200);
    expect(bucket.get).toHaveBeenCalledWith('k1.webp', undefined);
    expect(res.headers.get('content-type')).toBe('image/webp');
    expect(res.headers.get('etag')).toBe('"abc123"');
    expect(res.headers.get('cache-control')).toBe('public, no-cache');
    // The whole point of the address is that its content changes — the
    // key-based route is the one that may say immutable, and even a short
    // max-age left the owner's own preview showing a logo they had replaced.
    expect(res.headers.get('cache-control')).not.toContain('immutable');
    expect(res.headers.get('cache-control')).not.toContain('max-age');
    expect(await res.text()).toBe('webp-bytes');
  });

  it('follows a replaced logo, because the URL names the restaurant and not the object', async () => {
    const rest = await makeRestaurant({ logoKey: 'old.png' });
    const bucket = { get: vi.fn(async (key: string) => fakeObject(`bytes-of-${key}`)) };

    const before = await (await GET(eventFor(rest.slug, { bucket }))).text();
    await db.update(restaurant).set({ logoKey: 'new.png' }).where(eq(restaurant.id, rest.id));
    const after = await (await GET(eventFor(rest.slug, { bucket }))).text();

    expect(before).toBe('bytes-of-old.png');
    expect(after).toBe('bytes-of-new.png');
  });

  it('answers 304 without reading the body when the client already has this version', async () => {
    const rest = await makeRestaurant({ logoKey: 'k1.webp' });
    // R2 itself evaluates the condition: metadata only when it fails.
    const bucket = {
      get: vi.fn(async (_key: string, opts?: { onlyIf?: { etagDoesNotMatch?: string } }) =>
        opts?.onlyIf?.etagDoesNotMatch === 'abc123'
          ? { httpEtag: '"abc123"', httpMetadata: { contentType: 'image/webp' } }
          : fakeObject('webp-bytes')
      )
    };

    const res = await GET(eventFor(rest.slug, { bucket, headers: { 'if-none-match': '"abc123"' } }));

    expect(res.status).toBe(304);
    expect(res.headers.get('etag')).toBe('"abc123"');
    expect(bucket.get).toHaveBeenCalledWith('k1.webp', { onlyIf: { etagDoesNotMatch: 'abc123' } });
    // A weak validator is the same question.
    const weak = await GET(
      eventFor(rest.slug, { bucket, headers: { 'if-none-match': 'W/"abc123"' } })
    );
    expect(weak.status).toBe(304);
  });

  it('serves a transparent pixel, not a 404, once the logo has been removed', async () => {
    // An email sent while there was a logo still has an <img> in its
    // masthead; an empty box over the printed name reads as nothing, a
    // broken-image icon reads as a fault.
    const rest = await makeRestaurant({ logoKey: null });

    // No bucket at all — the pixel needs none.
    const res = await GET(eventFor(rest.slug, { bucket: null }));

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('cache-control')).toBe('public, no-cache');
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([...bytes.subarray(0, 4)]).toEqual(PNG_SIG);
    expect(bytes.length).toBe(68);
  });

  it('is a 404 for a slug that is nobody', async () => {
    const thrown = await thrownBy(() => GET(eventFor('no-such-place', { bucket: null })));
    expect(thrown?.status).toBe(404);
  });

  it('reports an unbound bucket rather than pretending, when there is a logo to serve', async () => {
    const rest = await makeRestaurant({ logoKey: 'k1.webp' });
    const thrown = await thrownBy(() => GET(eventFor(rest.slug, { bucket: null })));
    expect(thrown?.status).toBe(500);
  });

  it('is a 404 when the row points at an object that is gone', async () => {
    const rest = await makeRestaurant({ logoKey: 'vanished.png' });
    const bucket = { get: vi.fn(async () => null) };
    const thrown = await thrownBy(() => GET(eventFor(rest.slug, { bucket })));
    expect(thrown?.status).toBe(404);
    // Re-read once, found the same key, and did not try the bucket twice.
    expect(bucket.get).toHaveBeenCalledTimes(1);
  });

  // The row and the object are read in two steps, and a replace or remove can
  // land between them. PGlite is single-connection, so the race cannot be run
  // for real; the interleaving is written out instead — the action's effect
  // is applied from inside the first `bucket.get`, i.e. after the route read
  // the row and before it reached the object.
  describe('a replace or remove landing mid-request', () => {
    const setKey = (id: string, logoKey: string | null) =>
      db.update(restaurant).set({ logoKey }).where(eq(restaurant.id, id));

    it('follows a replace to the new object instead of a transient 404', async () => {
      const rest = await makeRestaurant({ logoKey: 'old.png' });
      const bucket = {
        get: vi.fn(async (key: string) => {
          if (key === 'old.png') {
            // The owner's replace completes now: row → new.png, old.png deleted.
            await setKey(rest.id, 'new.png');
            return null;
          }
          return fakeObject(`bytes-of-${key}`, 'new-etag');
        })
      };

      const res = await GET(eventFor(rest.slug, { bucket }));

      expect(res.status).toBe(200);
      expect(await res.text()).toBe('bytes-of-new.png');
      expect(res.headers.get('etag')).toBe('"new-etag"');
      expect(bucket.get.mock.calls.map((c) => c[0])).toEqual(['old.png', 'new.png']);
    });

    it('serves the pixel when the logo was removed mid-request', async () => {
      const rest = await makeRestaurant({ logoKey: 'old.png' });
      const bucket = {
        get: vi.fn(async () => {
          await setKey(rest.id, null);
          return null;
        })
      };

      const res = await GET(eventFor(rest.slug, { bucket }));

      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('image/png');
      expect((await res.arrayBuffer()).byteLength).toBe(68);
      expect(bucket.get).toHaveBeenCalledTimes(1);
    });

    it('carries the conditional request through to the retry', async () => {
      const rest = await makeRestaurant({ logoKey: 'old.png' });
      const bucket = {
        get: vi.fn(async (key: string, opts?: { onlyIf?: { etagDoesNotMatch?: string } }) => {
          if (key === 'old.png') {
            await setKey(rest.id, 'new.png');
            return null;
          }
          // The client's copy is of the *old* logo, so its etag cannot match
          // the new object: R2 returns a body, and the guest sees the swap.
          expect(opts?.onlyIf?.etagDoesNotMatch).toBe('old-etag');
          return fakeObject('bytes-of-new.png', 'new-etag');
        })
      };

      const res = await GET(
        eventFor(rest.slug, { bucket, headers: { 'if-none-match': '"old-etag"' } })
      );

      expect(res.status).toBe(200);
      expect(res.headers.get('etag')).toBe('"new-etag"');
    });

    it('retries at most once — a key that changes twice is still a 404, not a loop', async () => {
      const rest = await makeRestaurant({ logoKey: 'k1.png' });
      let n = 0;
      const bucket = {
        get: vi.fn(async () => {
          n += 1;
          await setKey(rest.id, `k${n + 1}.png`);
          return null;
        })
      };

      const thrown = await thrownBy(() => GET(eventFor(rest.slug, { bucket })));

      expect(thrown?.status).toBe(404);
      expect(bucket.get).toHaveBeenCalledTimes(2);
    });
  });
});
