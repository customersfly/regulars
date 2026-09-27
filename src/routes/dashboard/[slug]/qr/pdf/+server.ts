import { restaurantOf } from '$lib/server/access';
import { cardPdfFile } from '$lib/server/qr';
import type { RequestHandler } from './$types';

/** The printable table card. Anyone who reaches the restaurant downloads it; uploading is admin work. */
export const GET: RequestHandler = async (event) => {
  const rest = restaurantOf(event.locals);
  return cardPdfFile(event.platform, rest.qrPdfKey, rest.slug);
};
