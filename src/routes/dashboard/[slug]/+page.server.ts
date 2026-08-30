import { ownerStats } from '$lib/server/dashboard-stats';
import { requireMembership } from '$lib/server/membership';
import { qrSvg } from '$lib/server/qr';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const rest = await requireMembership(event, event.params.slug);

  const stats = await ownerStats(rest);

  // The request's origin, like every other link the app builds, so the code on
  // screen is the one for the site you are looking at — localhost, LAN, preview
  // or production — and not whichever one an env var was last set to.
  const signupUrl = `${event.url.origin}/${rest.slug}/vip`;

  return {
    restaurantName: rest.name,
    slug: rest.slug,
    paused: rest.pausedAt !== null,
    timezone: rest.timezone,
    stats,
    signupUrl,
    qrSvg: qrSvg(signupUrl),
    /**
     * Whether a printable table card has been made for this restaurant, and
     * when. The key itself stays on the server — the download is addressed by
     * restaurant (`qr/pdf`), so the page needs to know only that there is one.
     *
     * Designing and replacing the card is admin work (decisions.md §41); what
     * the owner gets here is the file, so they can reprint without asking.
     */
    card: { ready: rest.qrPdfKey !== null, madeAt: rest.qrPdfUploadedAt }
  };
};
