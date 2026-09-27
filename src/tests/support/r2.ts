/**
 * An in-memory stand-in for an R2 bucket, for the specs that exercise upload
 * flows end to end: what was stored, what was deleted, and in which order.
 *
 * `calls` records `put:<key>` / `delete:<key>` in sequence, which is how a
 * spec proves the replace order is store-new → point-row → delete-old.
 */
export function fakeBucket() {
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
      store.delete(key);
    }
  };
}

export type FakeBucket = ReturnType<typeof fakeBucket>;

/** What the PDF upload specs post: short, and opening with the magic bytes the upload checks. */
export const PDF_TEXT = '%PDF-1.7\nfake body';

export const pdfFile = () => new File([PDF_TEXT], 'card.pdf', { type: 'application/pdf' });
