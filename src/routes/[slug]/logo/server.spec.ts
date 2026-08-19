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
  });
});
