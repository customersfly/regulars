import { restaurantOf } from '$lib/server/access';
import { requirePartner } from '$lib/server/partners';
import { cardPdfFile } from '$lib/server/qr';
import type { RequestHandler } from './$types';

/** A partner code's printable window card. */
export const GET: RequestHandler = async (event) => {
  const rest = restaurantOf(event.locals);
  const partner = await requirePartner(rest.id, event.params.key);
  return cardPdfFile(event.platform, partner.qrPdfKey, rest.slug, partner.key);
};
