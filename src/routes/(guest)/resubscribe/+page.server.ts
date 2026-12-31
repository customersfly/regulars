import { subscriptionFor } from '#lib/server/email-preference.js';
import type { PageServerLoad } from './$types';

// Opening the link only reads: link scanners issue GETs.
export const load: PageServerLoad = ({ url }) =>
  subscriptionFor(url.searchParams.get('token') ?? '');
