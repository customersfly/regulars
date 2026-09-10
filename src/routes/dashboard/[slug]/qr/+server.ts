import { error } from '@sveltejs/kit';
import { requireMembership } from '$lib/server/membership';
import { findPartnerCampaign } from '$lib/server/offers';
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

  // `?partner=` asks for one partner sign's code instead of the restaurant's
  // own — the same file, pointed at `/{slug}/vip/{key}`. Validated against this
  // restaurant's signs rather than interpolated: the segment is untrusted, and
  // a code that encodes a key naming nothing is a code that prints a 404.
  // A switched-off sign still downloads; its URL still works, and leads to the
  // ordinary signup page.
  const key = event.url.searchParams.get('partner');
  const sign = key ? await findPartnerCampaign(rest.id, key) : undefined;
  if (key && !sign) error(404, 'There is no sign at that address.');

  const path = sign ? `/${rest.slug}/vip/${sign.key}` : `/${rest.slug}/vip`;
  const filename = sign ? `${rest.slug}-${sign.key}-signup-qr` : `${rest.slug}-signup-qr`;

  return new Response(await qrPng(`${event.url.origin}${path}`), {
    headers: {
      'content-type': 'image/png',
      'content-disposition': `attachment; filename="${filename}.png"`,
      // Behind a membership check, so never a shared cache's to keep.
      'cache-control': 'private, no-store'
    }
  });
};
