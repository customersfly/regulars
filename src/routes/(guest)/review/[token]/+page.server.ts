import { error, redirect } from '@sveltejs/kit';
import { reviewDestination } from '#lib/server/doors.js';
import type { PageServerLoad } from './$types';

/** 302, since the restaurant's review URL is editable. */
export const load: PageServerLoad = async ({ params }) => {
  const url = await reviewDestination(params.token);
  if (!url) error(404, 'This review link doesn’t work');
  redirect(302, url, { external: true });
};
