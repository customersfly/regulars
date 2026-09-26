import { error } from '@sveltejs/kit';
import { requireMembership } from '$lib/server/membership';
import { findPartner } from '$lib/server/partners';
import { cardPdfFile } from '$lib/server/qr-files';
import type { RequestHandler } from './$types';

/**
 * A partner code's printable card, as the owner's download.
 *
 * The same rule as the restaurant's own card (`../../pdf`): the card is
 * designed for this restaurant and handed to it, so the owner can reprint
 * without asking us; designing, uploading and replacing stay admin work.
 * `requireMembership` is the whole authorization.
 */
export const GET: RequestHandler = async (event) => {
  const rest = await requireMembership(event, event.params.slug);
  const found = await findPartner(rest.id, event.params.key);
  if (!found) error(404, 'There is no partner code with that name.');
  if (!found.qrPdfKey) error(404, 'No card has been made for this partner yet.');

  return cardPdfFile(event.platform, found.qrPdfKey, `${rest.slug}-${found.key}-card.pdf`);
};
