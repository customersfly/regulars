import { describe, expect, it, vi } from 'vitest';
import { GET } from './+server';

/**
 * The address the *pages* use for a logo. It names the object rather than the
 * restaurant, which is what lets it cache immutably — a key is a random UUID
 * and is never reused, so the bytes behind one can never change. Guest mail
 * uses `/[slug]/logo` instead, for the opposite reason; see that route.
 *
 * This route needs no database, so there is no `resetDb` here.
 */

function eventFor(
  key: string,
  opts: {
    bucket?: { get: ReturnType<typeof vi.fn> } | null;
    fallback?: { get: ReturnType<typeof vi.fn> };
  } = {}
) {
  const platform =
    opts.bucket === null
      ? undefined
      : { env: { UPLOADS: opts.bucket, UPLOADS_FALLBACK: opts.fallback } };
  return { params: { key }, platform } as unknown as Parameters<typeof GET>[0];
}

const object = (body: string, contentType = 'image/webp') => ({
  body: new Blob([body]).stream(),
  httpEtag: '"abc123"',
  httpMetadata: { contentType }
});

async function thrownBy(fn: () => unknown) {
  try {
    await fn();
    return null;
  } catch (e) {
    return e as { status?: number };
  }
}

describe('GET /logos/[key]', () => {
  it('serves the object immutably, since a key is never reused', async () => {
    const bucket = { get: vi.fn(async () => object('webp-bytes')) };

    const res = await GET(eventFor('k1.webp', { bucket }));

    expect(res.status).toBe(200);
    expect(await res.text()).toBe('webp-bytes');
    expect(bucket.get).toHaveBeenCalledWith('k1.webp', undefined);
    expect(res.headers.get('content-type')).toBe('image/webp');
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(res.headers.get('etag')).toBe('"abc123"');
    // Only ever a checked image type goes in, but the browser is told not to
    // second-guess that on our own origin.
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('falls back to octet-stream when R2 recorded no content type', async () => {
    const bucket = { get: vi.fn(async () => ({ ...object('bytes'), httpMetadata: undefined })) };

    const res = await GET(eventFor('k1.webp', { bucket }));

    expect(res.headers.get('content-type')).toBe('application/octet-stream');
  });

  it('is a 404 for a key the bucket does not have', async () => {
    const bucket = { get: vi.fn(async () => null) };

    const thrown = await thrownBy(() => GET(eventFor('gone.webp', { bucket })));

    expect(thrown?.status).toBe(404);
  });

  it('reports an unbound bucket rather than pretending', async () => {
    const thrown = await thrownBy(() => GET(eventFor('k1.webp', { bucket: null })));

    expect(thrown?.status).toBe(500);
  });

  // A preview's rows are a Neon branch of production and name objects only
  // production's bucket holds. This is the surface where that showed up as
  // broken images on every page.
  describe('on a preview, where a read-only fallback bucket is bound', () => {
    it("serves a logo only production's bucket holds", async () => {
      const bucket = { get: vi.fn(async () => null) };
      const fallback = { get: vi.fn(async () => object('production-bytes')) };

      const res = await GET(eventFor('prod.webp', { bucket, fallback }));

      expect(res.status).toBe(200);
      expect(await res.text()).toBe('production-bytes');
      expect(bucket.get).toHaveBeenCalledWith('prod.webp', undefined);
      expect(fallback.get).toHaveBeenCalledWith('prod.webp', undefined);
    });

    it("prefers the preview's own object and leaves the fallback alone", async () => {
      const bucket = { get: vi.fn(async () => object('preview-bytes')) };
      const fallback = { get: vi.fn(async () => object('production-bytes')) };

      const res = await GET(eventFor('fresh.webp', { bucket, fallback }));

      expect(await res.text()).toBe('preview-bytes');
      expect(fallback.get).not.toHaveBeenCalled();
    });

    it('still 404s when neither bucket has the key', async () => {
      // The read-through fixes a preview's empty bucket; it does not turn a
      // genuinely missing object into something quieter.
      const bucket = { get: vi.fn(async () => null) };
      const fallback = { get: vi.fn(async () => null) };

      const thrown = await thrownBy(() => GET(eventFor('nowhere.webp', { bucket, fallback })));

      expect(thrown?.status).toBe(404);
    });
  });
});
