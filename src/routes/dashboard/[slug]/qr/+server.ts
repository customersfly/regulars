import { requireMembership } from '$lib/server/membership';
import { signupQrFile } from '$lib/server/qr-files';
import type { RequestHandler } from './$types';

/**
 * The owner's own signup QR, as a PNG. An endpoint runs no parent load, so
 * `requireMembership` here is the entire authorization.
 */
export const GET: RequestHandler = async (event) => {
  const rest = await requireMembership(event, event.params.slug);
  return signupQrFile(event.url.origin, rest.slug, 'png');
};
