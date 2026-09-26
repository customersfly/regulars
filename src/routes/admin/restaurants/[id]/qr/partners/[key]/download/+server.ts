import { partnerFromParams } from '$lib/server/admin-routes';
import { qrFormat, signupQrFile } from '$lib/server/qr-files';
import type { RequestHandler } from './$types';

/**
 * One partner code's QR as a downloadable file, the restaurant's own download
 * pointed at `/{slug}/vip?via={key}`. A retired partner still downloads: its
 * code still credits it. The /admin hooks guard is the authorization.
 */
export const GET: RequestHandler = async (event) => {
  const { rest, partner } = await partnerFromParams(event);
  return signupQrFile(event.url.origin, rest.slug, qrFormat(event.url), partner.key);
};
