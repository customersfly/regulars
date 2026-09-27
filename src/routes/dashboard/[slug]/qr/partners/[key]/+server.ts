import { restaurantOf } from '$lib/server/access';
import { requirePartner } from '$lib/server/partners';
import { signupQrFile } from '$lib/server/qr';
import type { RequestHandler } from './$types';

/** One partner code's QR, pointed at its `?via=` URL. A retired code still downloads: it still credits. */
export const GET: RequestHandler = async (event) => {
  const rest = restaurantOf(event.locals);
  const partner = await requirePartner(rest.id, event.params.key);
  return signupQrFile(event.url, rest.slug, partner.key);
};
