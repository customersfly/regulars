import { requireMembership } from '$lib/server/membership';
import { qrPng } from '$lib/server/qr-png';
import type { RequestHandler } from './$types';

/**
 * The owner's own signup QR, as a PNG. An endpoint runs no parent load, so
 * `requireMembership` here is the entire authorization.
 */
export const GET: RequestHandler = async (event) => {
  const rest = await requireMembership(event, event.params.slug);

  return new Response(await qrPng(`${event.url.origin}/${rest.slug}/vip`), {
    headers: {
      'content-type': 'image/png',
      'content-disposition': `attachment; filename="${rest.slug}-signup-qr.png"`,
      // Behind a membership check, so never a shared cache's to keep.
      'cache-control': 'private, no-store'
    }
  });
};
