import { partnerFromParams } from '$lib/server/admin-routes';
import { partnerSignupUrl } from '$lib/server/partners';
import { qrFile, qrFormat } from '$lib/server/qr-files';
import type { RequestHandler } from './$types';

/**
 * One partner code's QR as a downloadable file, the restaurant's own download
 * pointed at `/{slug}/vip?via={key}`. A retired partner still downloads: its
 * code still credits it. The /admin hooks guard is the authorization.
 */
export const GET: RequestHandler = async (event) => {
  const { rest, partner } = await partnerFromParams(event);
  return qrFile(
    partnerSignupUrl(event.url.origin, rest.slug, partner.key),
    `${rest.slug}-${partner.key}-signup-qr`,
    qrFormat(event.url)
  );
};
