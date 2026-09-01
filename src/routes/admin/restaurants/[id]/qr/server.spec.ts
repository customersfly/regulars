import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { resetDb } from '../../../../../tests/support/db';
import { fakeBucket, type FakeBucket } from '../../../../../tests/support/r2';
import { makeRestaurant, makeWelcome } from '../../../../../tests/support/seed';
import { actions, load } from './+page.server';

/**
 * The QR page's PDF slot. The replace order — store-new → point-row →
 * delete-old — is the same discipline the logo save follows, and the `calls`
 * log on the fake bucket is what proves it held.
 */

function eventFor(id: string, opts: { file?: File | null; bucket?: FakeBucket | null } = {}) {
  const form = new FormData();
  if (opts.file) form.set('pdf', opts.file);
  const platform =
    opts.bucket === null ? undefined : { env: { UPLOADS: opts.bucket ?? fakeBucket() } };
  return {
    params: { id },
    url: new URL(`https://test.local/admin/restaurants/${id}/qr`),
    request: { formData: async () => form },
    platform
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

function pdfFile(): File {
  return new File(['%PDF-1.7\nfake body'], 'card.pdf', { type: 'application/pdf' });
}

/** The load's result, in the shape the page consumes (the house cast). */
const loadData = async (event: Parameters<typeof load>[0]) =>
  (await load(event)) as {
    signupUrl: string;
    prompt: string | null;
    qrSvg: string;
    pdf: { uploaded: boolean; uploadedAt: Date | null };
  };

async function pdfColumnsOf(id: string) {
  const [row] = await db
    .select({ qrPdfKey: restaurant.qrPdfKey, qrPdfUploadedAt: restaurant.qrPdfUploadedAt })
    .from(restaurant)
    .where(eq(restaurant.id, id));
  return row;
}

describe('/admin/restaurants/[id]/qr load', () => {
  beforeEach(resetDb);

  it('builds the prompt from the welcome offer and the request origin', async () => {
    const rest = await makeRestaurant({ address: '100 Main St, Testville, MA 02100' });
    await makeWelcome(rest.id);

    const data = await loadData(eventFor(rest.id));

    expect(data.signupUrl).toBe(`https://test.local/${rest.slug}/vip`);
    expect(data.prompt).toContain(`https://test.local/${rest.slug}/vip`);
    expect(data.prompt).toContain(rest.name);
    expect(data.prompt).toContain('100 Main St, Testville, MA 02100');
    // The seeded welcome text, lowercased the way the VIP page renders it.
    expect(data.prompt).toContain('a free starter on your next visit');
    expect(data.qrSvg).toContain('<svg');
    expect(data.pdf).toEqual({ uploaded: false, uploadedAt: null });
  });

  it('offers no prompt when the welcome campaign is missing', async () => {
    // The signup page 500s in this state (`requireWelcome`), so a card printed
    // from invented copy would advertise a gift nobody can claim. The QR and
    // upload sections stay useful; the prompt is withheld and the page says why.
    const rest = await makeRestaurant();
    const data = await loadData(eventFor(rest.id));
    expect(data.prompt).toBeNull();
    expect(data.qrSvg).toContain('<svg');
  });

  it('404s for a restaurant that does not exist', async () => {
    const thrown = await thrownBy(() => loadData(eventFor('no-such-id')));
    expect(thrown?.status).toBe(404);
  });
});

describe('uploadPdf', () => {
  beforeEach(resetDb);

  it('stores the PDF and points the row at it', async () => {
    const rest = await makeRestaurant();
    const bucket = fakeBucket();

    const result = await actions.uploadPdf(eventFor(rest.id, { file: pdfFile(), bucket }));

    expect(result).toEqual({ pdfSaved: true });
    const row = await pdfColumnsOf(rest.id);
    expect(row.qrPdfKey).toMatch(/^qr-pdf-.*\.pdf$/);
    expect(row.qrPdfUploadedAt).toBeInstanceOf(Date);
    const stored = bucket.store.get(row.qrPdfKey!);
    expect(stored?.contentType).toBe('application/pdf');
    expect(new TextDecoder().decode(stored?.bytes)).toBe('%PDF-1.7\nfake body');
    // The page reports it too.
    expect((await loadData(eventFor(rest.id, { bucket }))).pdf.uploaded).toBe(true);
  });

  it('replaces: stores the new file before deleting the old one', async () => {
    const rest = await makeRestaurant();
    const bucket = fakeBucket();
    await actions.uploadPdf(eventFor(rest.id, { file: pdfFile(), bucket }));
    const oldKey = (await pdfColumnsOf(rest.id)).qrPdfKey!;

    await actions.uploadPdf(eventFor(rest.id, { file: pdfFile(), bucket }));

    const newKey = (await pdfColumnsOf(rest.id)).qrPdfKey!;
    expect(newKey).not.toBe(oldKey);
    expect(bucket.store.has(newKey)).toBe(true);
    expect(bucket.store.has(oldKey)).toBe(false);
    // Store-new → point-row → delete-old, in that order: a failure part-way
    // can orphan an object but never leave the row pointing at a deleted one.
    expect(bucket.calls.indexOf(`delete:${oldKey}`)).toBeGreaterThan(
      bucket.calls.indexOf(`put:${newKey}`)
    );
  });

  it('rejects a non-PDF without writing anything', async () => {
    const rest = await makeRestaurant();
    const bucket = fakeBucket();
    const fake = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'card.pdf', {
      type: 'application/pdf'
    });

    const result = (await actions.uploadPdf(eventFor(rest.id, { file: fake, bucket }))) as {
      status: number;
      data: Record<string, string>;
    };

    expect(result.status).toBe(400);
    expect(result.data.pdfMessage).toContain("isn't a PDF");
    expect(bucket.calls).toEqual([]);
    expect((await pdfColumnsOf(rest.id)).qrPdfKey).toBeNull();
  });

  it('asks for a file when none was chosen', async () => {
    const rest = await makeRestaurant();
    const result = (await actions.uploadPdf(eventFor(rest.id))) as {
      status: number;
      data: Record<string, string>;
    };
    expect(result.status).toBe(400);
    expect(result.data.pdfMessage).toContain('Choose a PDF');
  });

  it('fails plainly when the bucket is not bound', async () => {
    const rest = await makeRestaurant();
    const result = (await actions.uploadPdf(
      eventFor(rest.id, { file: pdfFile(), bucket: null })
    )) as { status: number; data: Record<string, string> };
    expect(result.status).toBe(500);
    expect(result.data.pdfMessage).toContain('not configured');
  });

  it('404s for a restaurant that does not exist', async () => {
    const thrown = await thrownBy(() =>
      actions.uploadPdf(eventFor('no-such-id', { file: pdfFile() }))
    );
    expect(thrown?.status).toBe(404);
  });
});

describe('removePdf', () => {
  beforeEach(resetDb);

  it('clears the columns and deletes the object', async () => {
    const rest = await makeRestaurant();
    const bucket = fakeBucket();
    await actions.uploadPdf(eventFor(rest.id, { file: pdfFile(), bucket }));
    const key = (await pdfColumnsOf(rest.id)).qrPdfKey!;

    const result = await actions.removePdf(eventFor(rest.id, { bucket }));

    expect(result).toEqual({ pdfRemoved: true });
    expect(await pdfColumnsOf(rest.id)).toEqual({ qrPdfKey: null, qrPdfUploadedAt: null });
    expect(bucket.store.has(key)).toBe(false);
  });

  it('treats an already-removed PDF as done rather than failed', async () => {
    const rest = await makeRestaurant();
    const bucket = fakeBucket();
    const result = await actions.removePdf(eventFor(rest.id, { bucket }));
    expect(result).toEqual({ pdfRemoved: true });
    expect(bucket.calls).toEqual([]);
  });
});
