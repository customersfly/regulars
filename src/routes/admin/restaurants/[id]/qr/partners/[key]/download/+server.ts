import { restaurantOf } from '$lib/server/access';
import { requirePartner } from '$lib/server/partners';
import { qrFormat, signupQrFile } from '$lib/server/qr-files';
import type { RequestHandler } from './$types';

/**
 * One partner code's QR as a downloadable file, the restaurant's own download
 * pointed at `/{slug}/vip?via={key}`. A retired partner still downloads: its
 * code still credits it.
 */
export const GET: RequestHandler = async (event) => {
  const rest = restaurantOf(event.locals);
  const partner = await requirePartner(rest.id, event.params.key);
  return signupQrFile(event.url.origin, rest.slug, qrFormat(event.url), partner.key);
};
