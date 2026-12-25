import { error, redirect } from '@sveltejs/kit';
import { reviewDestination } from '#lib/server/doors.js';
import type { PageServerLoad } from './$types';

/**
 * The review request text's short stand-in for the restaurant's Google review link, keyed on
 * the guest's offer token. It only resolves; 302, since the review URL is editable.
 */
export const load: PageServerLoad = async ({ params }) => {
  const url = await reviewDestination(params.token);
  if (!url) error(404, 'This review link doesn’t work');
  redirect(302, url, { external: true });
};
