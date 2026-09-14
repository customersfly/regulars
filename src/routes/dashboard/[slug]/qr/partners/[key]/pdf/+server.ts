import { error } from '@sveltejs/kit';
import { requireMembership } from '$lib/server/membership';
import { findPartner } from '$lib/server/partners';
import { getUpload } from '$lib/server/uploads';
import type { RequestHandler } from './$types';

/**
 * A partner code's printable card, as the owner's download.
 *
 * The same rule as the restaurant's own card (`../../pdf`, decisions.md §41):
 * the card is designed for this restaurant and handed to it, so the owner can
 * reprint without asking us; designing, uploading and replacing stay admin
 * work. `requireMembership` is the whole authorization, and `private, no-store`
 * because the URL names the partner rather than the object behind it.
 */
export const GET: RequestHandler = async (event) => {
  const rest = await requireMembership(event, event.params.slug);
  const found = await findPartner(rest.id, event.params.key);
  if (!found) error(404, 'There is no partner code with that name.');
  if (!found.qrPdfKey) error(404, 'No card has been made for this partner yet.');

  const env = event.platform?.env;
  if (!env?.UPLOADS) error(500, 'Uploads are not configured.');

  const object = await getUpload(env, found.qrPdfKey);
  if (!object) error(404, 'The card is no longer in storage.');

  return new Response(object.body as unknown as BodyInit, {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="${rest.slug}-${found.key}-card.pdf"`,
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-store'
    }
  });
};
