import { requireMembership } from '$lib/server/membership';
import { qrPng } from '$lib/server/qr-png';
import type { RequestHandler } from './$types';

/**
 * The owner's own signup QR, as a PNG they can print or post.
 *
 * `requireMembership` is repeated here rather than left to the layout for the
 * reason the module's own comment gives: the slug is untrusted input and an
 * endpoint runs no parent load, so this call is the entire authorization.
 *
 * PNG rather than the SVG the admin page serves because of where this one goes.
 * An owner wanting a second run of table tents, a window sticker or a post is
 * dropping the file into Canva or a phone, and neither takes SVG; the printer
 * who wants vector is being handed the file by us anyway.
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
