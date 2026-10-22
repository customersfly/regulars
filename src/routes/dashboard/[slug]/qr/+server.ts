import { restaurantOf } from '#lib/server/access.js';
import { signupQrFile } from '#lib/server/qr.js';
import type { RequestHandler } from './$types';

/** The signup QR: a PNG, or the SVG under `?format=svg`. Owners and admins alike. */
export const GET: RequestHandler = async (event) => {
  const rest = restaurantOf(event);
  return signupQrFile(event.url, rest.slug);
};
