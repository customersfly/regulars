/**
 * An in-memory stand-in for an R2 bucket, for the specs that exercise upload
 * flows end to end: what was stored, what was deleted, and in which order.
 * (The settings spec keeps a thinner vi.fn pair of its own — it only asserts
 * calls; this one also serves the bytes back.)
 *
 * `calls` records `put:<key>` / `delete:<key>` in sequence, which is how a
 * spec proves the replace order is store-new → point-row → delete-old.
 */
export function fakeBucket() {
  const store = new Map<string, { bytes: Uint8Array; contentType?: string }>();
  const calls: string[] = [];
  return {
    store,
    calls,
    async put(
      key: string,
      value: ArrayBuffer | Uint8Array,
      opts?: { httpMetadata?: { contentType?: string } }
    ) {
      calls.push(`put:${key}`);
      const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
      store.set(key, { bytes, contentType: opts?.httpMetadata?.contentType });
    },
    async get(key: string) {
      const object = store.get(key);
      if (!object) return null;
      return {
        body: object.bytes,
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
