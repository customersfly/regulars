import { error } from '@sveltejs/kit';
import { requireRestaurant } from '#lib/server/guards.js';
import { findPartner } from '#lib/server/partners.js';
import { qrDownload, signupCode } from '#lib/server/qr.js';
import type { RequestHandler } from './$types';

/** The signup code as a PNG; `?partner=key` for an active partner code's. Private, never cached. */
export const GET: RequestHandler = async ({ params, url }) => {
  const r = await requireRestaurant(params.slug);
  const key = url.searchParams.get('partner');
  const p = key ? await findPartner(r.id, key) : undefined;
  if (key && (!p || p.retiredAt)) error(404, 'That partner code was not found.');
  const code = signupCode(url.origin, r, p);
  return qrDownload(code.url, code.name, 'png');
};
