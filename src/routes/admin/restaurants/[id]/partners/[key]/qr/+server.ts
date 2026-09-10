import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { findPartnerCampaign } from '$lib/server/offers';
import { qrSvg } from '$lib/server/qr';
import { qrPng } from '$lib/server/qr-png';
import type { RequestHandler } from './$types';

/**
 * One partner sign's QR code as a downloadable file — the restaurant's own
 * download (`../../qr/download`) pointed at `/{slug}/vip/{key}` instead.
 *
 * Same two formats and the same reasoning: a real response with
 * Content-Disposition rather than a `data:` URI, because Safari ignores an
 * anchor's `download` attribute for those; SVG by default for the printer, PNG
 * for whatever goes into a design tool.
 *
 * A **switched-off** sign still downloads. The sign exists, its URL still
 * works — it leads to the ordinary signup page — and an admin reprinting or
 * filing the artwork for a partnership that is between seasons is doing
 * ordinary work. The 404 is for a key that names no sign at all.
 */
export const GET: RequestHandler = async ({ params, url }) => {
  const [row] = await db
    .select({ id: restaurant.id, slug: restaurant.slug })
    .from(restaurant)
    .where(eq(restaurant.id, params.id))
    .limit(1);
  if (!row) error(404, 'Restaurant not found');

  const sign = await findPartnerCampaign(row.id, params.key);
  if (!sign) error(404, 'There is no sign at that address.');

  const signupUrl = `${url.origin}/${row.slug}/vip/${sign.key}`;
  const filename = `${row.slug}-${sign.key}-signup-qr`;

  if (url.searchParams.get('format') === 'png') {
    return new Response(await qrPng(signupUrl), {
      headers: {
        'content-type': 'image/png',
        'content-disposition': `attachment; filename="${filename}.png"`
      }
    });
  }

  return new Response(qrSvg(signupUrl), {
    headers: {
      'content-type': 'image/svg+xml; charset=utf-8',
      'content-disposition': `attachment; filename="${filename}.svg"`
    }
  });
};
