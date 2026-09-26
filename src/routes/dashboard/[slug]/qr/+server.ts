import { requireMembership } from '$lib/server/membership';
import { restaurantSignupUrl } from '$lib/server/partners';
import { qrFile } from '$lib/server/qr-files';
import type { RequestHandler } from './$types';

/**
 * The owner's own signup QR, as a PNG. An endpoint runs no parent load, so
 * `requireMembership` here is the entire authorization.
 */
export const GET: RequestHandler = async (event) => {
  const rest = await requireMembership(event, event.params.slug);
  return qrFile(restaurantSignupUrl(event.url.origin, rest.slug), `${rest.slug}-signup-qr`, 'png');
};
