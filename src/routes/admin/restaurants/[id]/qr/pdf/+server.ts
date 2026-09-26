import { error } from '@sveltejs/kit';
import { restaurantFromParams } from '$lib/server/admin-routes';
import { cardPdfFile } from '$lib/server/qr-files';
import type { RequestHandler } from './$types';

/**
 * The uploaded printable QR PDF, as a download. Addressed by restaurant, not
 * by object key, so the URL stays stable while the file gets replaced; unlike
 * /logos/[key], where a key is never reused and the object can be cached
 * immutably. Admin-gated by the hooks guard, like everything under /admin.
 */
export const GET: RequestHandler = async (event) => {
  const rest = await restaurantFromParams(event);
  if (!rest.qrPdfKey) error(404, 'No PDF has been uploaded for this restaurant.');
  return cardPdfFile(event.platform, rest.qrPdfKey, `${rest.slug}-signup-qr.pdf`);
};
