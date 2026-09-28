/**
 * An in-memory stand-in for an R2 bucket, for the specs that exercise upload
 * flows end to end: what was stored, what was deleted, and in which order.
 *
 * `calls` records `put:<key>` / `delete:<key>` in sequence, which is how a
 * spec proves the replace order is store-new → point-row → delete-old.
 * `watch` runs before each write lands, with the same `put:` / `delete:` label,
 * so a spec can read the row as the bucket call found it.
 */
export function fakeBucket(options: { watch?: (call: string) => unknown } = {}) {
  const store = new Map<string, { bytes: Uint8Array<ArrayBuffer>; contentType?: string }>();
  const calls: string[] = [];
  return {
    store,
    calls,
    async put(
      key: string,
      value: ArrayBuffer | Blob,
      opts?: { httpMetadata?: { contentType?: string } }
    ) {
      calls.push(`put:${key}`);
      await options.watch?.(`put:${key}`);
      const bytes = new Uint8Array(value instanceof Blob ? await value.arrayBuffer() : value);
      store.set(key, { bytes, contentType: opts?.httpMetadata?.contentType });
    },
    async get(key: string) {
      const object = store.get(key);
      if (!object) return null;
      return {
        body: new Blob([object.bytes]).stream(),
        httpMetadata: { contentType: object.contentType },
        httpEtag: `"${key}"`
      };
    },
    async delete(key: string) {
      calls.push(`delete:${key}`);
      await options.watch?.(`delete:${key}`);
      store.delete(key);
    }
  };
}

export type FakeBucket = ReturnType<typeof fakeBucket>;

/** What the PDF upload specs post: short, and opening with the magic bytes the upload checks. */
export const PDF_TEXT = '%PDF-1.7\nfake body';

export const pdfFile = () => new File([PDF_TEXT], 'card.pdf', { type: 'application/pdf' });

/**
 * The Worker bindings for a route that reads or writes uploads: `bucket` as
 * UPLOADS, plus any other binding a spec names, such as a preview's
 * UPLOADS_FALLBACK (only specs may spell that one; `meta.spec.ts` checks the
 * rest of the source). Cast once here: `App.Platform` also carries the
 * adapter's `ctx`, `context` and `caches`, which no upload route reads.
 */
export function uploadsPlatform(
  bucket: FakeBucket,
  others: Record<string, FakeBucket | undefined> = {}
): App.Platform {
  return { env: { UPLOADS: bucket, ...others } } as unknown as App.Platform;
}
