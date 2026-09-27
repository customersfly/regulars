import { beforeEach, describe, expect, it } from 'vitest';
import { routeEvent } from '../../../../../tests/support/requests';
import { resetDb } from '../../../../../tests/support/db';
import { thrownBy } from '../../../../../tests/support/thrown';
import { fakeBucket, PDF_TEXT, type FakeBucket } from '../../../../../tests/support/r2';
import { makeMember, makeRestaurant, makeUser } from '../../../../../tests/support/seed';
import { GET } from './+server';

// An endpoint runs no parent load, so the `requireMembership` call inside it
// is the only guard; nothing else in the suite would notice it going missing.

const eventFor = async (
  user: unknown,
  slug: string,
  bucket: FakeBucket | null,
  fallback?: FakeBucket
) =>
  ({
    ...(await routeEvent('/dashboard/[slug]/qr/pdf', { user, params: { slug } })),
    platform: bucket === null ? undefined : { env: { UPLOADS: bucket, UPLOADS_FALLBACK: fallback } }
  }) as unknown as Parameters<typeof GET>[0];

const BODY = new TextEncoder().encode(PDF_TEXT);

async function restWithCard(bucket: FakeBucket, key = 'qr-pdf-owner-test.pdf') {
  const rest = await makeRestaurant({ qrPdfKey: key, qrPdfUploadedAt: new Date() });
  await bucket.put(key, BODY.buffer, { httpMetadata: { contentType: 'application/pdf' } });
  return rest;
}

describe('GET /dashboard/[slug]/qr/pdf', () => {
  beforeEach(resetDb);

  it('serves a member the stored bytes, named after their restaurant', async () => {
    const bucket = fakeBucket();
    const rest = await restWithCard(bucket);
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);

    const res = await GET(await eventFor(owner, rest.slug, bucket));

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toBe(
      `attachment; filename="${rest.slug}-table-card.pdf"`
    );
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(BODY);
  });

  it("refuses another restaurant's card", async () => {
    const bucket = fakeBucket();
    const mine = await makeRestaurant();
    const theirs = await restWithCard(bucket);
    const owner = await makeUser();
    await makeMember(owner.id, mine.id);

    const thrown = await thrownBy(async () => GET(await eventFor(owner, theirs.slug, bucket)));

    expect(thrown?.status).toBe(404);
  });

  it('serves an admin any restaurant, membership or not', async () => {
    const bucket = fakeBucket();
    const rest = await restWithCard(bucket);
    const admin = await makeUser({ role: 'admin' });

    const res = await GET(await eventFor(admin, rest.slug, bucket));

    expect(res.status).toBe(200);
  });

  it('sends a signed-out visitor to the login page', async () => {
    const bucket = fakeBucket();
    const rest = await restWithCard(bucket);

    const thrown = await thrownBy(async () => GET(await eventFor(undefined, rest.slug, bucket)));

    expect(thrown?.status).toBe(302);
    expect(thrown?.location).toContain('/login');
  });

  it('is not for the staff login', async () => {
    const bucket = fakeBucket();
    const rest = await restWithCard(bucket);
    const staff = await makeUser({ role: 'staff' });
    await makeMember(staff.id, rest.id);

    const thrown = await thrownBy(async () => GET(await eventFor(staff, rest.slug, bucket)));

    expect(thrown?.status).toBe(403);
  });

  it('404s when no card has been made yet', async () => {
    const rest = await makeRestaurant();
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);

    const thrown = await thrownBy(async () => GET(await eventFor(owner, rest.slug, fakeBucket())));

    expect(thrown?.status).toBe(404);
  });

  it('404s when the row points at an object that is gone', async () => {
    const rest = await makeRestaurant({ qrPdfKey: 'qr-pdf-vanished.pdf' });
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);

    const thrown = await thrownBy(async () => GET(await eventFor(owner, rest.slug, fakeBucket())));

    expect(thrown?.status).toBe(404);
  });

  it('fails plainly when the bucket is not bound', async () => {
    const bucket = fakeBucket();
    const rest = await restWithCard(bucket);
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);

    const thrown = await thrownBy(async () => GET(await eventFor(owner, rest.slug, null)));

    expect(thrown?.status).toBe(500);
  });

  it('serves a card only production holds, on a preview', async () => {
    // The read-through decides where the bytes come from, never who may have them.
    const bucket = fakeBucket();
    const fallback = fakeBucket();
    const rest = await restWithCard(fallback, 'qr-pdf-production.pdf');
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);

    const res = await GET(await eventFor(owner, rest.slug, bucket, fallback));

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

    const thrown = await thrownBy(async () =>
      GET(await eventFor(owner, theirs.slug, bucket, fallback))
    );

    expect(thrown?.status).toBe(404);
  });
});
