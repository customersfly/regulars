import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '../../../../../tests/support/db';
import { fakeBucket, type FakeBucket } from '../../../../../tests/support/r2';
import { makeMember, makeRestaurant, makeUser } from '../../../../../tests/support/seed';
import { GET } from './+server';

/**
 * The owner's copy of the printable table card.
 *
 * An endpoint runs no parent load, so the dashboard layout's guard does not
 * cover this route: the `requireMembership` call inside it is the only thing
 * between an owner and another restaurant's card. Nothing else in the suite
 * would notice if it went missing, which is what this file is for — the same
 * reason its sibling `qr/server.spec.ts` exists.
 */

const eventFor = (
  user: unknown,
  slug: string,
  bucket: FakeBucket | null,
  fallback?: FakeBucket
) =>
  ({
    locals: { user },
    params: { slug },
    url: new URL(`https://test.local/dashboard/${slug}/qr/pdf`),
    platform: bucket === null ? undefined : { env: { UPLOADS: bucket, UPLOADS_FALLBACK: fallback } }
  }) as unknown as Parameters<typeof GET>[0];

/** SvelteKit's `error`/`redirect` throw; this reads what they threw. */
async function thrownBy(fn: () => unknown) {
  try {
    await fn();
    return null;
  } catch (e) {
    return e as { status?: number; location?: string };
  }
}

const BODY = new TextEncoder().encode('%PDF-1.7\nfake body');

async function restWithCard(bucket: FakeBucket, key = 'qr-pdf-owner-test.pdf') {
  const rest = await makeRestaurant({ qrPdfKey: key, qrPdfUploadedAt: new Date() });
  await bucket.put(key, BODY, { httpMetadata: { contentType: 'application/pdf' } });
  return rest;
}

describe('GET /dashboard/[slug]/qr/pdf', () => {
  beforeEach(resetDb);

  it('serves a member the stored bytes, named after their restaurant', async () => {
    const bucket = fakeBucket();
    const rest = await restWithCard(bucket);
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);

    const res = await GET(eventFor(owner, rest.slug, bucket));

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toBe(
      `attachment; filename="${rest.slug}-table-card.pdf"`
    );
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    // `private` because it is behind a membership check; `no-store` because
    // this URL names the restaurant and the object behind it is replaced.
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(BODY);
  });

  it("refuses another restaurant's card", async () => {
    const bucket = fakeBucket();
    const mine = await makeRestaurant();
    const theirs = await restWithCard(bucket);
    const owner = await makeUser();
    await makeMember(owner.id, mine.id);

    const thrown = await thrownBy(() => GET(eventFor(owner, theirs.slug, bucket)));

    expect(thrown?.status).toBe(404);
  });

  it('serves an admin any restaurant, membership or not', async () => {
    // An admin is an owner of every restaurant on this surface (decisions.md §38).
    const bucket = fakeBucket();
    const rest = await restWithCard(bucket);
    const admin = await makeUser({ role: 'admin' });

    const res = await GET(eventFor(admin, rest.slug, bucket));

    expect(res.status).toBe(200);
  });

  it('sends a signed-out visitor to the login page', async () => {
    const bucket = fakeBucket();
    const rest = await restWithCard(bucket);

    const thrown = await thrownBy(() => GET(eventFor(undefined, rest.slug, bucket)));

    expect(thrown?.status).toBe(302);
    expect(thrown?.location).toContain('/login');
  });

  it('is not for the staff login', async () => {
    // Staff hold a password on a shared device; the printable assets are the
    // owner's, and `requireMembership` is where that line is drawn.
    const bucket = fakeBucket();
    const rest = await restWithCard(bucket);
    const staff = await makeUser({ role: 'staff' });
    await makeMember(staff.id, rest.id);

    const thrown = await thrownBy(() => GET(eventFor(staff, rest.slug, bucket)));

    expect(thrown?.status).toBe(403);
  });

  it('404s when no card has been made yet', async () => {
    // The normal state for a new restaurant, and the page renders no download
    // in it — reachable only by typing the URL.
    const rest = await makeRestaurant();
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);

    const thrown = await thrownBy(() => GET(eventFor(owner, rest.slug, fakeBucket())));

    expect(thrown?.status).toBe(404);
  });

  it('404s when the row points at an object that is gone', async () => {
    const rest = await makeRestaurant({ qrPdfKey: 'qr-pdf-vanished.pdf' });
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);

    const thrown = await thrownBy(() => GET(eventFor(owner, rest.slug, fakeBucket())));

    expect(thrown?.status).toBe(404);
  });

  it('fails plainly when the bucket is not bound', async () => {
    const bucket = fakeBucket();
    const rest = await restWithCard(bucket);
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);

    const thrown = await thrownBy(() => GET(eventFor(owner, rest.slug, null)));

    expect(thrown?.status).toBe(500);
  });

  it('serves a card only production holds, on a preview', async () => {
    // The membership check still runs first: the read-through decides where
    // the bytes come from, never who may have them.
    const bucket = fakeBucket();
    const fallback = fakeBucket();
    const rest = await restWithCard(fallback, 'qr-pdf-production.pdf');
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);

    const res = await GET(eventFor(owner, rest.slug, bucket, fallback));

    expect(res.status).toBe(200);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(BODY);
    expect(fallback.calls).toEqual(['put:qr-pdf-production.pdf']);
  });

  it('still refuses a non-member, however the fallback would answer', async () => {
    const bucket = fakeBucket();
    const fallback = fakeBucket();
    const theirs = await restWithCard(fallback, 'qr-pdf-theirs.pdf');
    const mine = await makeRestaurant();
    const owner = await makeUser();
    await makeMember(owner.id, mine.id);

    const thrown = await thrownBy(() => GET(eventFor(owner, theirs.slug, bucket, fallback)));

    expect(thrown?.status).toBe(404);
  });
});
