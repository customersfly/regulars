import { error } from '@sveltejs/kit';
import { requireMembership } from '$lib/server/membership';
import { requirePartner } from '$lib/server/partners';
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
  const partner = await requirePartner(rest.id, event.params.key);
  if (!partner.qrPdfKey) error(404, 'No card has been made for this partner yet.');
  return cardPdfFile(event.platform, partner.qrPdfKey, rest.slug, partner.key);
};
