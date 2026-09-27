import { error } from '@sveltejs/kit';
import { restaurantOf } from '$lib/server/access';
import { cardPdfFile } from '$lib/server/qr-files';
import type { RequestHandler } from './$types';

/**
 * The uploaded printable QR PDF, as a download. Addressed by restaurant, not
 * by object key, so the URL stays stable while the file gets replaced; unlike
 * /logos/[key], where a key is never reused and the object can be cached
 * immutably.
 */
export const GET: RequestHandler = async (event) => {
  const rest = restaurantOf(event.locals);
  if (!rest.qrPdfKey) error(404, 'No PDF has been uploaded for this restaurant.');
  return cardPdfFile(event.platform, rest.qrPdfKey, rest.slug);
};
