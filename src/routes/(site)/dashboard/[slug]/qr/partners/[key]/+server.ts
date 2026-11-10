import { restaurantOf } from '#lib/server/access.js';
import { requirePartner } from '#lib/server/partners.js';
import { signupQrFile } from '#lib/server/qr.js';
import type { RequestHandler } from './$types';

/** One partner code's QR, pointed at its `?via=` URL. A retired code still downloads: it still credits. */
export const GET: RequestHandler = async (event) => {
  const rest = restaurantOf(event);
  const partner = await requirePartner(rest.id, event.params.key);
  return signupQrFile(event.url, rest.slug, partner.key);
};
