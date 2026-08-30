import { error } from '@sveltejs/kit';
import { requireMembership } from '$lib/server/membership';
import { getUpload } from '$lib/server/uploads';
import type { RequestHandler } from './$types';

/**
 * The owner's printable table card, as a download.
 *
 * The same object the admin page serves at `/admin/restaurants/[id]/qr/pdf`,
 * reached the owner's way. The card is designed for a restaurant and handed to
 * it (decisions.md §41) — an owner reprinting one should not have to ask us for
 * a file we are already storing under their name.
 *
 * Only the *download* crosses over. Uploading and removing stay admin-only:
 * the card is designed outside the app, and there is nothing an owner could do
 * with an upload slot except replace a card nobody would then have designed.
 *
 * `requireMembership` is repeated here rather than left to the layout for the
 * reason its own module gives: the slug is untrusted input and an endpoint runs
 * no parent load, so this call is the entire authorization. It returns the full
 * row, so `qrPdfKey` costs no second query.
 *
 * `private, no-store` for two separate reasons, both needed: **private**
 * because the response is behind a membership check and never a shared cache's
 * to keep, and **no-store** because this URL names the *restaurant* rather than
 * the object — the key behind it is replaced whenever a new card is uploaded,
 * unlike `/logos/[key]`, whose key is never reused and can be cached
 * immutably.
 */
export const GET: RequestHandler = async (event) => {
  const rest = await requireMembership(event, event.params.slug);

  // Reachable only by typing the URL: the dashboard renders no download until
  // a card exists. Worth answering plainly all the same.
  if (!rest.qrPdfKey) error(404, 'No printable card has been made for this restaurant yet.');

  const env = event.platform?.env;
  if (!env?.UPLOADS) error(500, 'Uploads are not configured.');

  const object = await getUpload(env, rest.qrPdfKey);
  if (!object) error(404, 'The card is no longer in storage.');

  // The slug is SLUG_RE-validated on the way in, so it cannot carry a quote or
  // a newline into the header — same reasoning as exportFilename.
  return new Response(object.body as unknown as BodyInit, {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="${rest.slug}-table-card.pdf"`,
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-store'
    }
  });
};
