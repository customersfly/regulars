import { restaurantOf } from '#lib/server/access.js';
import { cardPdfFile } from '#lib/server/qr.js';
import type { RequestHandler } from './$types';

/** The printable table card. Anyone who reaches the restaurant downloads it; uploading is admin work. */
export const GET: RequestHandler = async (event) => {
  const rest = restaurantOf(event);
  return cardPdfFile(rest.qrPdfKey, rest.slug);
};
