import { error } from '@sveltejs/kit';
import { requireMembership } from '$lib/server/membership';
import { findPartner, partnerSignupUrl } from '$lib/server/partners';
import { qrFile } from '$lib/server/qr-files';
import type { RequestHandler } from './$types';

/**
 * One partner code's QR, as the owner's PNG: the owner's own signup QR
 * (`../../+server.ts`) pointed at the partner's `?via=` URL.
 *
 * `requireMembership` is repeated here because an endpoint runs no parent load:
 * the slug is untrusted input and this call is the whole authorization. The key
 * is looked up inside the restaurant it returned, so another restaurant's key
 * matches nothing.
 */
export const GET: RequestHandler = async (event) => {
  const rest = await requireMembership(event, event.params.slug);
  const found = await findPartner(rest.id, event.params.key);
  if (!found) error(404, 'There is no partner code with that name.');

  return qrFile(
    partnerSignupUrl(event.url.origin, rest.slug, found.key),
    `${rest.slug}-${found.key}-signup-qr`,
    'png'
  );
};
