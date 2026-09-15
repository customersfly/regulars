import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { restaurant } from '$lib/server/db/schema';
import { findPartner, partnerSignupUrl } from '$lib/server/partners';
import { qrSvg } from '$lib/server/qr';
import { qrPng } from '$lib/server/qr-png';
import type { RequestHandler } from './$types';

/**
 * One partner code's QR as a downloadable file, the restaurant's own download
 * pointed at `/{slug}/vip?via={key}`. A retired partner still downloads: its
 * code still credits it. The /admin hooks guard is the authorization.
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
  // Both are SLUG_RE-validated, so neither needs escaping for the header.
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
