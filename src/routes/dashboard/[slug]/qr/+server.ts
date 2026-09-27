import { restaurantOf } from '$lib/server/access';
import { signupQrFile } from '$lib/server/qr';
import type { RequestHandler } from './$types';

/** The signup QR: a PNG, or the SVG under `?format=svg`. Owners and admins alike. */
export const GET: RequestHandler = async (event) => {
  const rest = restaurantOf(event.locals);
  return signupQrFile(event.url, rest.slug);
};
