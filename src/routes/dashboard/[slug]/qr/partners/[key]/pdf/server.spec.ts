import { beforeEach, describe, expect, it } from 'vitest';
import { routeEvent } from '../../../../../../../tests/support/requests';
import { resetDb } from '../../../../../../../tests/support/db';
import { thrownBy } from '../../../../../../../tests/support/thrown';
import { fakeBucket, PDF_TEXT, type FakeBucket } from '../../../../../../../tests/support/r2';
import {
  makeMember,
  makePartner,
  makeRestaurant,
  makeUser
} from '../../../../../../../tests/support/seed';
import { GET } from './+server';

const eventFor = async (user: unknown, slug: string, key: string, bucket: FakeBucket) =>
  ({
    ...(await routeEvent('/dashboard/[slug]/qr/partners/[key]/pdf', {
      user,
      params: { slug, key }
    })),
    platform: { env: { UPLOADS: bucket } }
  }) as unknown as Parameters<typeof GET>[0];

describe('GET /dashboard/[slug]/qr/partners/[key]/pdf', () => {
  beforeEach(resetDb);

  it('serves the partner’s window card, named after the restaurant and the partner', async () => {
    const bucket = fakeBucket();
    const rest = await makeRestaurant();
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);
    await makePartner(rest.id, { key: 'barber', qrPdfKey: 'qr-pdf-barber.pdf' });
    await bucket.put('qr-pdf-barber.pdf', new TextEncoder().encode(PDF_TEXT).buffer);

    const res = await GET(await eventFor(owner, rest.slug, 'barber', bucket));

    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toBe(
      `attachment; filename="${rest.slug}-barber-card.pdf"`
    );
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(await res.text()).toBe(PDF_TEXT);
  });

  it('404s a partner with no card, and another restaurant’s partner', async () => {
    const bucket = fakeBucket();
    const rest = await makeRestaurant();
    const theirs = await makeRestaurant();
    const admin = await makeUser({ role: 'admin' });
    await makePartner(rest.id, { key: 'barber' });
    await makePartner(theirs.id, { key: 'gym', qrPdfKey: 'qr-pdf-gym.pdf' });

    const none = await thrownBy(async () =>
      GET(await eventFor(admin, rest.slug, 'barber', bucket))
    );
    const other = await thrownBy(async () => GET(await eventFor(admin, rest.slug, 'gym', bucket)));

    expect(none?.status).toBe(404);
    expect(other?.status).toBe(404);
  });
});
