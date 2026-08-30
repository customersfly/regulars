import { describe, expect, it, vi } from 'vitest';
import type { R2Bucket } from '@cloudflare/workers-types';
import { getUpload } from './uploads';

/**
 * The read-through a preview depends on, and the isolation production depends
 * on. What is being held here is that the fallback is consulted only on a
 * miss, is never written to, and does not exist at all where it is unbound —
 * which is every deployment but a preview.
 */

/** A bucket that holds `keys` and records every method reached on it. */
function bucketWith(...keys: string[]) {
  const calls: string[] = [];
  const bucket = {
    calls,
    get: vi.fn(async (key: string, options?: unknown) => {
      calls.push(`get:${key}`);
      return keys.includes(key)
        ? { body: `${key}-bytes`, httpEtag: `"${key}"`, seen: options }
        : null;
    }),
    put: vi.fn(async (key: string) => {
      calls.push(`put:${key}`);
    }),
    delete: vi.fn(async (key: string) => {
      calls.push(`delete:${key}`);
    })
  };
  return bucket;
}

type Fake = ReturnType<typeof bucketWith>;

/** The shape the routes pass: `platform.env`, with the fallback only sometimes bound. */
function envOf(uploads: Fake, fallback?: Fake) {
  return { UPLOADS: uploads, UPLOADS_FALLBACK: fallback } as unknown as {
    UPLOADS: R2Bucket;
    UPLOADS_FALLBACK?: R2Bucket;
  };
}

describe('getUpload', () => {
  describe('where no fallback is bound — production and local dev', () => {
    it('serves from the only bucket there is', async () => {
      const uploads = bucketWith('logo.webp');

      const object = await getUpload(envOf(uploads), 'logo.webp');

      expect(object).toMatchObject({ body: 'logo.webp-bytes' });
      expect(uploads.calls).toEqual(['get:logo.webp']);
    });

    it('returns null on a miss rather than reaching for anything else', async () => {
      // The callers turn this into a 404, and that is deliberate: a genuinely
      // missing object stays a visible fault instead of degrading quietly.
      const uploads = bucketWith();

      expect(await getUpload(envOf(uploads), 'gone.webp')).toBeNull();
    });
  });

  describe('where a fallback is bound — a preview', () => {
    it('serves its own object without consulting the fallback', async () => {
      // A logo uploaded on the preview must win over production's, or an
      // owner testing a new mark would keep being shown the old one.
      const uploads = bucketWith('new.webp');
      const fallback = bucketWith('new.webp');

      const object = await getUpload(envOf(uploads, fallback), 'new.webp');

      expect(object).toMatchObject({ body: 'new.webp-bytes' });
      expect(uploads.calls).toEqual(['get:new.webp']);
      expect(fallback.calls).toEqual([]);
    });

    it('falls through to production for a key only production holds', async () => {
      // The whole point: the preview database is a Neon branch, so this key
      // came from a production row and its object was never in this bucket.
      const uploads = bucketWith();
      const fallback = bucketWith('prod.webp');

      const object = await getUpload(envOf(uploads, fallback), 'prod.webp');

      expect(object).toMatchObject({ body: 'prod.webp-bytes' });
      expect(uploads.calls).toEqual(['get:prod.webp']);
      expect(fallback.calls).toEqual(['get:prod.webp']);
    });

    it('is null only when both buckets miss', async () => {
      const uploads = bucketWith();
      const fallback = bucketWith();

      expect(await getUpload(envOf(uploads, fallback), 'nowhere.webp')).toBeNull();
      expect(fallback.calls).toEqual(['get:nowhere.webp']);
    });

    it('never writes to the fallback, on a hit or a miss', async () => {
      // Cloudflare has no read-only R2 binding, so this — with the
      // meta.spec.ts guard that keeps `UPLOADS_FALLBACK` out of every other
      // module — is what "read-only" actually means here.
      const fallback = bucketWith('prod.pdf');

      await getUpload(envOf(bucketWith(), fallback), 'prod.pdf');
      await getUpload(envOf(bucketWith(), fallback), 'absent.pdf');

      expect(fallback.put).not.toHaveBeenCalled();
      expect(fallback.delete).not.toHaveBeenCalled();
      expect(fallback.calls).toEqual(['get:prod.pdf', 'get:absent.pdf']);
    });

    it('passes the conditional read through to whichever bucket answers', async () => {
      // /[slug]/logo asks R2 to evaluate If-None-Match so a 304 costs no
      // object read. A fallback handed the key but not the condition would
      // send the full body to a client that already had it.
      const options = { onlyIf: { etagDoesNotMatch: 'abc123' } };
      const uploads = bucketWith();
      const fallback = bucketWith('prod.webp');

      await getUpload(envOf(uploads, fallback), 'prod.webp', options);

      expect(uploads.get).toHaveBeenCalledWith('prod.webp', options);
      expect(fallback.get).toHaveBeenCalledWith('prod.webp', options);
    });

    it('short-circuits on a bodiless 304 from the preview bucket', async () => {
      // R2 answers a matching etag with an R2Object carrying no body. It is
      // truthy, so it must be returned as-is: the client's copy is good and
      // there is nothing the fallback could add. Treating "no body" as a miss
      // would fetch production's bytes on every revalidation of a preview's
      // own logo.
      const notModified = { httpEtag: '"abc123"' };
      const uploads = { get: vi.fn(async () => notModified) };
      const fallback = bucketWith('k.webp');

      const object = await getUpload(
        envOf(uploads as unknown as Fake, fallback),
        'k.webp',
        { onlyIf: { etagDoesNotMatch: 'abc123' } }
      );

      expect(object).toBe(notModified);
      expect(fallback.calls).toEqual([]);
    });
  });
});
