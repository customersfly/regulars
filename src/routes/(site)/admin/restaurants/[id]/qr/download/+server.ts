import { error } from '@sveltejs/kit';
import { requireRestaurantById } from '#lib/server/guards.js';
import { findPartner } from '#lib/server/partners.js';
import { qrDownload, signupCode } from '#lib/server/qr.js';
import type { RequestHandler } from './$types';

/** A signup code as a PNG, or `?format=svg`; `?partner=key` for a partner's. */
export const GET: RequestHandler = async ({ params, url }) => {
  const r = await requireRestaurantById(params.id);
  const key = url.searchParams.get('partner');
  const p = key ? await findPartner(r.id, key) : undefined;
  if (key && !p) error(404, 'That partner code was not found.');
  const code = signupCode(url.origin, r, p);
  return qrDownload(code.url, code.name, url.searchParams.get('format') === 'svg' ? 'svg' : 'png');
};
