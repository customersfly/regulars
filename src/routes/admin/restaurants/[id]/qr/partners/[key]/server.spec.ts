import { beforeEach, describe, expect, it } from 'vitest';
import { findPartner } from '$lib/server/partners';
import { resetDb } from '../../../../../../../tests/support/db';
import { fakeBucket, type FakeBucket } from '../../../../../../../tests/support/r2';
import { makePartner, makeRestaurant, makeWelcome } from '../../../../../../../tests/support/seed';
import { actions, load } from './+page.server';

/**
 * One partner code's page: its prompt and its card slot. The card follows the
 * restaurant card's replace order — store-new → point-row → delete-old — and
 * the `calls` log on the fake bucket is what proves it held.
 */

function eventFor(id: string, key: string, opts: { file?: File | null; bucket?: FakeBucket } = {}) {
  const form = new FormData();
  if (opts.file) form.set('pdf', opts.file);
  return {
    params: { id, key },
    url: new URL(`https://test.local/admin/restaurants/${id}/qr/partners/${key}`),
    request: { formData: async () => form },
    platform: { env: { UPLOADS: opts.bucket ?? fakeBucket() } }
  } as unknown as Parameters<typeof load>[0] & Parameters<typeof actions.uploadPdf>[0];
}

/** SvelteKit's `error` throws; this reads what it threw. */
async function thrownBy(fn: () => unknown) {
  try {
    await fn();
    return null;
  } catch (e) {
    return e as { status?: number };
  }
}

const pdfFile = () => new File(['%PDF-1.7\nfake body'], 'card.pdf', { type: 'application/pdf' });

type Loaded = {
  signupUrl: string;
  prompt: string | null;
  partner: { name: string; key: string; retired: boolean };
  pdf: { uploaded: boolean };
};

describe('/admin/restaurants/[id]/qr/partners/[key]', () => {
  beforeEach(resetDb);

  it('404s a key that names no partner of this restaurant', async () => {
    const rest = await makeRestaurant();
    const other = await makeRestaurant();
    await makePartner(other.id, { key: 'gym' });

    expect((await thrownBy(() => load(eventFor(rest.id, 'gym'))))?.status).toBe(404);
  });

  it('builds the prompt for this partner’s window, around its own URL', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, {}, [{ description: 'A free tiramisù on your next visit' }]);
    await makePartner(rest.id, { key: 'barber', name: 'Main Street Barber' });

    const data = (await load(eventFor(rest.id, 'barber'))) as unknown as Loaded;

    expect(data.signupUrl).toBe(`https://test.local/${rest.slug}/vip?via=barber`);
    expect(data.prompt).toContain('window of Main Street Barber');
    expect(data.prompt).toContain(data.signupUrl);
    expect(data.pdf.uploaded).toBe(false);
  });

  it('offers no prompt without a welcome offer to put on the card', async () => {
    const rest = await makeRestaurant();
    await makePartner(rest.id, { key: 'barber' });

    expect(((await load(eventFor(rest.id, 'barber'))) as unknown as Loaded).prompt).toBeNull();
  });

  it('stores a replacement card before pointing at it, and only then deletes the old one', async () => {
    const rest = await makeRestaurant();
    await makePartner(rest.id, { key: 'barber' });
    const bucket = fakeBucket();

    expect(
      await actions.uploadPdf(eventFor(rest.id, 'barber', { file: pdfFile(), bucket }))
    ).toEqual({
      pdfSaved: true
    });
    const first = (await findPartner(rest.id, 'barber'))!.qrPdfKey!;
    expect(bucket.store.has(first)).toBe(true);

    await actions.uploadPdf(eventFor(rest.id, 'barber', { file: pdfFile(), bucket }));
    const second = (await findPartner(rest.id, 'barber'))!.qrPdfKey!;

    expect(second).not.toBe(first);
    expect(bucket.calls).toEqual([`put:${first}`, `put:${second}`, `delete:${first}`]);
    expect(bucket.store.has(first)).toBe(false);
  });

  it('removes a card by clearing the partner first, then the object', async () => {
    const rest = await makeRestaurant();
    await makePartner(rest.id, { key: 'barber' });
    const bucket = fakeBucket();
    await actions.uploadPdf(eventFor(rest.id, 'barber', { file: pdfFile(), bucket }));
    const stored = (await findPartner(rest.id, 'barber'))!.qrPdfKey!;

    expect(await actions.removePdf(eventFor(rest.id, 'barber', { bucket }))).toEqual({
      pdfRemoved: true
    });

    const after = await findPartner(rest.id, 'barber');
    expect(after?.qrPdfKey).toBeNull();
    expect(after?.qrPdfUploadedAt).toBeNull();
    expect(bucket.store.has(stored)).toBe(false);
  });
});
