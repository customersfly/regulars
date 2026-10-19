import { EMAIL_FROM } from '$app/env/private';
import { LOGO_ACCEPT_ATTR } from '#lib/server/uploads.js';
import { restaurantOf } from '#lib/server/access.js';
import { GUEST_ACCENTS, parseGuestAccent } from '#lib/guest-accent.js';
import { PALETTE, emailInk } from '#lib/server/email/templates/layout.js';
import type { PageServerLoad } from './$types';

/**
 * The owner's own settings: logo, ordering site, reply-to address, ink. The
 * provisioning facts (name, address, review link) stay with the admin form.
 * The name, slug and logo come from the layout's `restaurant`. The writes are
 * the remote forms in `settings.remote.ts`.
 */
export const load: PageServerLoad = async (event) => {
  const rest = restaurantOf(event);
  return {
    /** Read-only here: the mode changes what every link already in inboxes does. */
    redemption: rest.redemption,
    orderingUrl: rest.orderingUrl ?? '',
    contactEmail: rest.contactEmail ?? '',
    /** The guest paper's ink; null is the house amber (`#lib/guest-accent.js`). */
    accent: parseGuestAccent(rest.accent),
    accents: GUEST_ACCENTS,
    /** The From address on every guest email. Not a secret. */
    sendingAddress: EMAIL_FROM,
    logoAccept: LOGO_ACCEPT_ATTR,
    // The email preview's colours: the mail's own hex palette, which is light in every theme.
    email: {
      canvas: PALETTE.canvas,
      card: PALETTE.card,
      hairline: PALETTE.hairline,
      text: PALETTE.ink,
      muted: PALETTE.muted,
      ...emailInk(rest.accent)
    }
  };
};
