import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { findPartner, partnerSignupUrl } from '$lib/server/partners';
import { qrSvg } from '$lib/server/qr';
import { qrPng } from '$lib/server/qr-png';
import type { RequestHandler } from './$types';

/**
 * One partner code's QR, as a downloadable file — the restaurant's own download
 * (`../../../download`) pointed at `/{slug}/vip?via={key}` instead.
 *
 * Same two formats and the same reasoning: a real response with
 * Content-Disposition rather than a `data:` URI, because Safari ignores an
 * anchor's `download` attribute for those; SVG by default for the printer, PNG
 * for whatever goes into a design tool.
 *
 * A **retired** partner still downloads. Its code still works — it still
 * credits the partner — and filing or reprinting the artwork is ordinary work.
 * The 404 is for a key that names no partner of this restaurant. The /admin
 * hooks guard is the authorization.
 */
export const GET: RequestHandler = async ({ params, url }) => {
  const [row] = await db
    .select({ id: restaurant.id, slug: restaurant.slug })
    .from(restaurant)
    .where(eq(restaurant.id, params.id))
    .limit(1);
  if (!row) error(404, 'Restaurant not found');

  const found = await findPartner(row.id, params.key);
  if (!found) error(404, 'There is no partner code with that name.');

  const signupUrl = partnerSignupUrl(url.origin, row.slug, found.key);
  // Both slug and key are SLUG_RE-validated on the way in, so neither can carry
  // a quote or a newline into the header.
  const filename = `${row.slug}-${found.key}-signup-qr`;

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
