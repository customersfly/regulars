import { error } from '@sveltejs/kit';
import { restaurantOf } from '$lib/server/access';
import { cardPdfFile } from '$lib/server/qr-files';
import type { RequestHandler } from './$types';

/** The printable table card. Owners download it; uploading stays admin work. */
export const GET: RequestHandler = async (event) => {
  const rest = restaurantOf(event.locals);
  if (!rest.qrPdfKey) error(404, 'No printable card has been made for this restaurant yet.');
  return cardPdfFile(event.platform, rest.qrPdfKey, rest.slug);
};
