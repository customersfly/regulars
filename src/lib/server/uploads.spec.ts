import { describe, expect, it, vi } from 'vitest';
import { bindUploads, fakeBucket, PDF_TEXT, pdfFile } from '../../tests/support/r2';
import { bindBuckets } from '../../tests/support/cloudflare-workers';
import { settle } from '../../tests/support/requests';
import { getUpload, readCardUpload, removeUpload, replaceUpload } from './uploads';

/** The fallback is consulted only on a miss, never written to, and absent where unbound. */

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

/** Binds the buckets as a deployment would: the fallback only on a preview. */
function bind(uploads: Fake, fallback?: Fake) {
  bindBuckets({ UPLOADS: uploads, UPLOADS_FALLBACK: fallback } as Parameters<
    typeof bindBuckets
  >[0]);
}

describe('getUpload', () => {
  it('fails plainly when no bucket is bound, rather than answering "not found"', async () => {
    expect(await settle(() => getUpload('logo.webp'))).toMatchObject({ status: 500 });
  });

  describe('where no fallback is bound: production and local dev', () => {
    it('serves from the only bucket there is, and misses without reaching for anything else', async () => {
      const uploads = bucketWith('logo.webp');

      bind(uploads);

      expect(await getUpload('logo.webp')).toMatchObject({
        body: 'logo.webp-bytes'
      });
      bind(uploads);
      expect(await getUpload('gone.webp')).toBeNull();
      expect(uploads.calls).toEqual(['get:logo.webp', 'get:gone.webp']);
    });
  });

  describe('where a fallback is bound: a preview', () => {
    it('serves its own object without consulting the fallback', async () => {
      const uploads = bucketWith('new.webp');
      const fallback = bucketWith('new.webp');

      bind(uploads, fallback);

      const object = await getUpload('new.webp');

      expect(object).toMatchObject({ body: 'new.webp-bytes' });
      expect(uploads.calls).toEqual(['get:new.webp']);
      expect(fallback.calls).toEqual([]);
    });

    it('falls through to production for a key only production holds', async () => {
      // The preview database is a Neon branch, so this key came from a production row.
      const uploads = bucketWith();
      const fallback = bucketWith('prod.webp');

      bind(uploads, fallback);

      const object = await getUpload('prod.webp');

      expect(object).toMatchObject({ body: 'prod.webp-bytes' });
      expect(uploads.calls).toEqual(['get:prod.webp']);
      expect(fallback.calls).toEqual(['get:prod.webp']);
    });

    it('never writes to the fallback, on a hit or a miss, and is null only when both miss', async () => {
      // Cloudflare has no read-only R2 binding, so this test and the
      // meta.spec.ts guard are what "read-only" means here.
      const fallback = bucketWith('prod.pdf');

      bind(bucketWith(), fallback);
      await getUpload('prod.pdf');
      expect(await getUpload('absent.pdf')).toBeNull();

      expect(fallback.put).not.toHaveBeenCalled();
      expect(fallback.delete).not.toHaveBeenCalled();
      expect(fallback.calls).toEqual(['get:prod.pdf', 'get:absent.pdf']);
    });

    it('passes the conditional read through to whichever bucket answers', async () => {
      // A fallback handed the key but not the condition would send the full
      // body to a client that already had it.
      const options = { onlyIf: { etagDoesNotMatch: 'abc123' } };
      const uploads = bucketWith();
      const fallback = bucketWith('prod.webp');

      bind(uploads, fallback);

      await getUpload('prod.webp', options);

      expect(uploads.get).toHaveBeenCalledWith('prod.webp', options);
      expect(fallback.get).toHaveBeenCalledWith('prod.webp', options);
    });

    it('short-circuits on a bodiless 304 from the preview bucket', async () => {
      // R2 answers a matching etag with a bodiless R2Object; treating "no body"
      // as a miss would fetch production's bytes on every revalidation.
      const notModified = { httpEtag: '"abc123"' };
      const uploads = { get: vi.fn(async () => notModified) };
      const fallback = bucketWith('k.webp');

      bind(uploads as unknown as Fake, fallback);

      const object = await getUpload('k.webp', {
        onlyIf: { etagDoesNotMatch: 'abc123' }
      });

      expect(object).toBe(notModified);
      expect(fallback.calls).toEqual([]);
    });
  });
});

describe('replaceUpload', () => {
  // The routes' specs prove the happy order on real rows; these are the two
  // failures they cannot stage.
  const upload = {
    key: 'new.pdf',
    contentType: 'application/pdf',
    body: new TextEncoder().encode('%PDF-').buffer
  };

  it('stores, points, then deletes the old object, in that order', async () => {
    const bucket = bindUploads();
    const point = vi.fn(async () => {
      bucket.calls.push('point');
    });

    expect(await replaceUpload(upload, point, 'old.pdf')).toBeNull();
    expect(bucket.calls).toEqual(['put:new.pdf', 'point', 'delete:old.pdf']);
    expect(bucket.store.get('new.pdf')?.contentType).toBe('application/pdf');
  });

  it('never points the row at an object that failed to store', async () => {
    const bucket = bindUploads();
    bucket.put = async () => {
      throw new Error('R2 is down');
    };
    const point = vi.fn(async () => undefined);

    expect(await replaceUpload(upload, point, 'old.pdf')).toBe('store');
    expect(point).not.toHaveBeenCalled();
    expect(bucket.calls).toEqual([]);
  });

  it('keeps the old object and collects the new one when the row cannot be pointed', async () => {
    const bucket = bindUploads();
    const point = async () => {
      throw new Error('database is down');
    };

    expect(await replaceUpload(upload, point, 'old.pdf')).toBe('point');
    expect(bucket.calls).toEqual(['put:new.pdf', 'delete:new.pdf']);
  });

  it('hands the bucket bytes, never the File: workerd refuses the proxied one a remote form decodes', async () => {
    const bucket = bindUploads();
    const put = bucket.put;
    const received: unknown[] = [];
    bucket.put = async (key, value, opts) => {
      received.push(value);
      return put(key, value, opts);
    };
    const logo = new File([new Uint8Array([137, 80, 78, 71])], 'logo.png', { type: 'image/png' });

    const stored = { key: 'logo.png', contentType: 'image/png', body: logo };
    expect(await replaceUpload(stored, async () => undefined, null)).toBeNull();
    expect(received[0]).toBeInstanceOf(ArrayBuffer);
    expect([...bucket.store.get('logo.png')!.bytes]).toEqual([137, 80, 78, 71]);
  });
});

describe('removeUpload', () => {
  it('clears the row before deleting the object', async () => {
    const bucket = bindUploads();
    const clear = async () => {
      bucket.calls.push('clear');
    };

    expect(await removeUpload('old.pdf', clear)).toBe(true);
    expect(bucket.calls).toEqual(['clear', 'delete:old.pdf']);
  });

  it('leaves the object alone when the row cannot be cleared', async () => {
    const bucket = bindUploads();
    const clear = async () => {
      throw new Error('database is down');
    };

    expect(await removeUpload('old.pdf', clear)).toBe(false);
    expect(bucket.calls).toEqual([]);
  });
});

describe('readCardUpload', () => {
  it('treats a missing or empty field as "none chosen", not an error', async () => {
    expect(await readCardUpload(null)).toEqual({ status: 'none' });
    expect(await readCardUpload('a-string')).toEqual({ status: 'none' });
    // An empty file input still submits a File with size 0.
    expect(await readCardUpload(new File([], 'card.pdf'))).toEqual({ status: 'none' });
  });

  it('rejects a file over the size cap before reading it', async () => {
    const big = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'card.pdf');
    const result = await readCardUpload(big);
    expect(result).toEqual({ status: 'invalid', message: 'The PDF must be 10 MB or smaller.' });
  });

  it('decides by the %PDF- magic bytes, not the client-supplied type', async () => {
    // A PNG renamed to .pdf, declared as application/pdf.
    const fake = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])], 'card.pdf', {
      type: 'application/pdf'
    });
    expect(await readCardUpload(fake)).toEqual({
      status: 'invalid',
      message: "That file isn't a PDF."
    });

    // The reverse: real PDF bytes under an empty type (some browsers) pass.
    const real = new File(['%PDF-1.4\n…'], 'card.pdf', { type: '' });
    expect((await readCardUpload(real)).status).toBe('ok');
    // And a file shorter than the signature cannot carry it.
    expect((await readCardUpload(new File(['%PD'], 'card.pdf'))).status).toBe('invalid');
  });

  it('returns a flat prefixed key and the bytes it already read', async () => {
    const result = await readCardUpload(pdfFile());
    if (result.status !== 'ok') throw new Error(`expected ok, got ${result.status}`);
    // Flat because an R2 route param cannot contain a slash; prefixed to tell PDFs from logos.
    expect(result.key).toMatch(/^qr-pdf-[0-9a-f-]{36}\.pdf$/);
    expect(new TextDecoder().decode(result.body)).toBe(PDF_TEXT);
  });
});
