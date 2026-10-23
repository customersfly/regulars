import { describe, expect, it } from 'vitest';
import { fakeBucket, type FakeBucket } from '../../../tests/support/r2';
import { bindBuckets } from '../../../tests/support/cloudflare-workers';
import { routeEvent, settle } from '../../../tests/support/requests';
import { GET } from './+server';

// The address the pages use for a logo: it names the object, so it caches
// immutably. Guest mail uses `/[slug]/logo` instead. No rows, so no `db`.

async function fetchLogo(key: string, bucket?: FakeBucket, fallback?: FakeBucket) {
  bindBuckets(bucket ? { UPLOADS: bucket, UPLOADS_FALLBACK: fallback } : {});
  const event = await routeEvent('/logos/[key]', { params: { key } });
  return settle(() => GET(event as unknown as Parameters<typeof GET>[0]));
}

describe('GET /logos/[key]', () => {
  it('serves the object immutably, since a key is never reused', async () => {
    const bucket = fakeBucket();
    await bucket.put('k1.webp', new Blob(['webp-bytes']), {
      httpMetadata: { contentType: 'image/webp' }
    });
    await bucket.put('untyped', new Blob(['bytes']));

    const outcome = await fetchLogo('k1.webp', bucket);

    expect(outcome).toMatchObject({ kind: 'response', status: 200 });
    const res = (outcome as { response: Response }).response;
    expect(await res.text()).toBe('webp-bytes');
    expect(Object.fromEntries(res.headers)).toMatchObject({
      'content-type': 'image/webp',
      'cache-control': 'public, max-age=31536000, immutable',
      etag: '"k1.webp"',
      'x-content-type-options': 'nosniff'
    });
    // An object stored with no type is served as bytes, never sniffed.
    const untyped = (await fetchLogo('untyped', bucket)) as { response: Response };
    expect(untyped.response.headers.get('content-type')).toBe('application/octet-stream');
  });

  it('reads through getUpload, so a preview serves what only production holds', async () => {
    // Regression c58d165d: a preview's rows name objects only production's bucket holds.
    const fallback = fakeBucket();
    await fallback.put('prod.webp', new Blob(['production-bytes']));

    const outcome = await fetchLogo('prod.webp', fakeBucket(), fallback);

    expect(outcome).toMatchObject({ kind: 'response', status: 200 });
    expect(await (outcome as { response: Response }).response.text()).toBe('production-bytes');
  });

  it('is a 404 for a key the bucket does not have', async () => {
    expect(await fetchLogo('gone.webp', fakeBucket())).toMatchObject({
      kind: 'error',
      status: 404
    });
  });

  it('reports an unbound bucket rather than pretending', async () => {
    expect(await fetchLogo('k1.webp')).toMatchObject({ kind: 'error', status: 500 });
  });
});
