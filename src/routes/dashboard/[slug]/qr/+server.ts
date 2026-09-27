import { restaurantOf } from '$lib/server/access';
import { signupQrFile } from '$lib/server/qr-files';
import type { RequestHandler } from './$types';

/** The owner's own signup QR, as a PNG. */
export const GET: RequestHandler = async (event) => {
  const rest = restaurantOf(event.locals);
  return signupQrFile(event.url.origin, rest.slug, 'png');
};
