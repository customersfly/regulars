import { restaurantFromParams } from '$lib/server/admin-routes';
import { qrFormat, signupQrFile } from '$lib/server/qr-files';
import type { RequestHandler } from './$types';

/**
 * The signup QR as a downloadable file, SVG by default and PNG under
 * `?format=png`. Under `qr/download` because a clicked download link
 * negotiates as HTML and a sibling +server.ts would lose to the page.
 */
export const GET: RequestHandler = async (event) => {
  const rest = await restaurantFromParams(event);
  return signupQrFile(event.url.origin, rest.slug, qrFormat(event.url));
};
