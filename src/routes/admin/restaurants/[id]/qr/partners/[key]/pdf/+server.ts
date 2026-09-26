import { error } from '@sveltejs/kit';
import { partnerFromParams } from '$lib/server/admin-routes';
import { cardPdfFile } from '$lib/server/qr-files';
import type { RequestHandler } from './$types';

/**
 * A partner code's uploaded card, as a download, addressed by restaurant and
 * key exactly as the restaurant's own card is (`../../../pdf`). Admin-gated by
 * the hooks guard.
 */
export const GET: RequestHandler = async (event) => {
  const { rest, partner } = await partnerFromParams(event);
  if (!partner.qrPdfKey) error(404, 'No card has been uploaded for this partner.');
  return cardPdfFile(event.platform, partner.qrPdfKey, `${rest.slug}-${partner.key}-card.pdf`);
};
