import { restaurantOf } from '$lib/server/access';
import { requirePartner } from '$lib/server/partners';
import { signupQrFile } from '$lib/server/qr-files';
import type { RequestHandler } from './$types';

/** One partner code's QR, as a PNG pointed at the partner's `?via=` URL. */
export const GET: RequestHandler = async (event) => {
  const rest = restaurantOf(event.locals);
  const partner = await requirePartner(rest.id, event.params.key);
  return signupQrFile(event.url.origin, rest.slug, 'png', partner.key);
};
