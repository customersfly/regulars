import { error } from '@sveltejs/kit';
import { requireMembership } from '$lib/server/membership';
import { cardPdfFile } from '$lib/server/qr-files';
import type { RequestHandler } from './$types';

/**
 * The owner's printable table card, as a download; the same object the admin
 * page serves. Only the download crosses over: uploading and removing stay
 * admin work. An endpoint runs no parent load, so `requireMembership` here is
 * the entire authorization.
 */
export const GET: RequestHandler = async (event) => {
  const rest = await requireMembership(event, event.params.slug);
  if (!rest.qrPdfKey) error(404, 'No printable card has been made for this restaurant yet.');
  return cardPdfFile(event.platform, rest.qrPdfKey, `${rest.slug}-table-card.pdf`);
};
