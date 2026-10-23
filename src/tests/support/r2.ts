import { bindBuckets, unbindBuckets } from './cloudflare-workers';

/**
 * An in-memory stand-in for an R2 bucket, for the specs that exercise upload
 * flows end to end: what was stored, what was deleted, and in which order.
 *
 * `calls` records `put:<key>` / `delete:<key>` in sequence, which is how a
 * spec proves the replace order is store-new → point-row → delete-old.

 * `reads` records every `get` with the options it was asked with. An object's
 * etag is its key, and a read whose `etagDoesNotMatch` names it answers as R2
 * does when the condition fails: the metadata without a body.
 *
 * `watch` runs before each write lands, with the same `put:` / `delete:` label,
 * so a spec can read the row as the bucket call found it. `onGet` runs before
 * a read answers, which is how a spec lands a race mid-request (PGlite is
 * single-connection, so the interleaving is written out rather than run).
 */
export function fakeBucket(
  hooks: { watch?: (call: string) => unknown; onGet?: (key: string) => unknown } = {}
) {
  const store = new Map<string, { bytes: Uint8Array<ArrayBuffer>; contentType?: string }>();
  const calls: string[] = [];
  const reads: { key: string; options?: { onlyIf?: { etagDoesNotMatch?: string } } }[] = [];
  return {
    store,
    calls,
    reads,
    async put(
      key: string,
      value: ArrayBuffer | Blob,
      opts?: { httpMetadata?: { contentType?: string } }
    ) {
      calls.push(`put:${key}`);
      await hooks.watch?.(`put:${key}`);
      const bytes = new Uint8Array(value instanceof Blob ? await value.arrayBuffer() : value);
      store.set(key, { bytes, contentType: opts?.httpMetadata?.contentType });
    },
    async get(key: string, options?: { onlyIf?: { etagDoesNotMatch?: string } }) {
      reads.push({ key, options });
      await hooks.onGet?.(key);
      const object = store.get(key);
      if (!object) return null;
      const meta = { httpMetadata: { contentType: object.contentType }, httpEtag: `"${key}"` };
      if (options?.onlyIf?.etagDoesNotMatch === key) return meta;
      return { body: new Blob([object.bytes]).stream(), ...meta };
    },
    async delete(key: string) {
      calls.push(`delete:${key}`);
      await hooks.watch?.(`delete:${key}`);
      store.delete(key);
    }
  };
}

export type FakeBucket = ReturnType<typeof fakeBucket>;

/** What the PDF upload specs post: short, and opening with the magic bytes the upload checks. */
export const PDF_TEXT = '%PDF-1.7\nfake body';

export const pdfFile = () => new File([PDF_TEXT], 'card.pdf', { type: 'application/pdf' });

/**
 * Binds `bucket` (a fresh one by default) as the Worker's UPLOADS for the
 * current test and returns it; `null` leaves no bucket bound. A spec that
 * also binds a preview's fallback calls `bindBuckets` itself.
 */
export function bindUploads(bucket?: FakeBucket): FakeBucket;
export function bindUploads(bucket: FakeBucket | null | undefined): FakeBucket | null;
export function bindUploads(bucket: FakeBucket | null = fakeBucket()): FakeBucket | null {
  if (bucket) bindBuckets({ UPLOADS: bucket });
  else unbindBuckets();
  return bucket;
}
