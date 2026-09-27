import { error } from '@sveltejs/kit';
import { restaurantOf } from '$lib/server/access';
import { requirePartner } from '$lib/server/partners';
import { cardPdfFile } from '$lib/server/qr-files';
import type { RequestHandler } from './$types';

/**
 * A partner code's uploaded card, as a download, addressed by restaurant and
 * key exactly as the restaurant's own card is (`../../../pdf`).
 */
export const GET: RequestHandler = async (event) => {
  const rest = restaurantOf(event.locals);
  const partner = await requirePartner(rest.id, event.params.key);
  if (!partner.qrPdfKey) error(404, 'No card has been uploaded for this partner.');
  return cardPdfFile(event.platform, partner.qrPdfKey, rest.slug, partner.key);
};
