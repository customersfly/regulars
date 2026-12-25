import { error, redirect } from '@sveltejs/kit';
import { openOffer } from '#lib/server/doors.js';
import type { PageServerLoad } from './$types';

/**
 * The link every guest offer message carries; what each door does is `doors.ts`, posted from
 * `doors.remote.ts`. A redirect is a 302, never a 301: the destination is editable.
 */

/** Mail clients and link scanners fetch links the guest never tapped. */
function isPrefetch(request: Request): boolean {
  return (
    request.method === 'HEAD' ||
    Boolean(request.headers.get('sec-purpose')?.includes('prefetch')) ||
    request.headers.get('purpose') === 'prefetch'
  );
}

// Reads neither `url` nor search params, so choosing a gift (`?gift=`) never loads it again.
export const load: PageServerLoad = async ({ params, request }) => {
  const opened = await openOffer(params.token, { prefetch: isPrefetch(request) });
  if (opened.kind === 'gone') error(404, 'This gift link doesn’t work');
  if (opened.kind === 'redirect') redirect(302, opened.to, { external: true });
  return opened.view;
};
