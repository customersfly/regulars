import { error } from '@sveltejs/kit';
import { requireMembership } from '$lib/server/membership';
import { getUpload } from '$lib/server/uploads';
import type { RequestHandler } from './$types';

/**
 * The owner's printable table card, as a download; the same object the admin
 * page serves. Only the download crosses over: uploading and removing stay
 * admin work. An endpoint runs no parent load, so `requireMembership` here is
 * the entire authorization. `private, no-store`: the URL names the restaurant,
 * not the object, and the key behind it changes on every upload.
 */
export const GET: RequestHandler = async (event) => {
  const rest = await requireMembership(event, event.params.slug);

  if (!rest.qrPdfKey) error(404, 'No printable card has been made for this restaurant yet.');

  const env = event.platform?.env;
  if (!env?.UPLOADS) error(500, 'Uploads are not configured.');

  const object = await getUpload(env, rest.qrPdfKey);
  if (!object) error(404, 'The card is no longer in storage.');

  // The slug is SLUG_RE-validated, so it cannot carry a quote or a newline into the header.
  return new Response(object.body as unknown as BodyInit, {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="${rest.slug}-table-card.pdf"`,
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-store'
    }
  });
};
