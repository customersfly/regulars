import { restaurantFromParams } from '$lib/server/admin-routes';
import { restaurantSignupUrl } from '$lib/server/partners';
import { qrFile, qrFormat } from '$lib/server/qr-files';
import type { RequestHandler } from './$types';

/**
 * The signup QR as a downloadable file, SVG by default and PNG under
 * `?format=png`. Under `qr/download` because a clicked download link
 * negotiates as HTML and a sibling +server.ts would lose to the page.
 */
export const GET: RequestHandler = async (event) => {
  const rest = await restaurantFromParams(event);
  return qrFile(
    restaurantSignupUrl(event.url.origin, rest.slug),
    `${rest.slug}-signup-qr`,
    qrFormat(event.url)
  );
};
