import { error } from '@sveltejs/kit';
import { subscriptionFor } from '#lib/server/email-preference.js';
import type { PageServerLoad } from './$types';

// Opening the link only reads: link scanners issue GETs. The form beside it writes.
export const load: PageServerLoad = async ({ url }) => {
  const token = url.searchParams.get('token') ?? '';
  const found = await subscriptionFor(token);
  if (!found) error(404, 'This link doesn’t work');
  return { ...found, token };
};
