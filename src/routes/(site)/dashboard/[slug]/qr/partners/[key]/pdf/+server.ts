import { restaurantOf } from '#lib/server/access.js';
import { requirePartner } from '#lib/server/partners.js';
import { cardPdfFile } from '#lib/server/qr.js';
import type { RequestHandler } from './$types';

/** A partner code's printable window card. */
export const GET: RequestHandler = async (event) => {
  const rest = restaurantOf(event);
  const partner = await requirePartner(rest.id, event.params.key);
  return cardPdfFile(partner.qrPdfKey, rest.slug, partner.key);
};
