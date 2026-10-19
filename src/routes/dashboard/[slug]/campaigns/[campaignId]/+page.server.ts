import { error } from '@sveltejs/kit';
import { restaurantOf } from '#lib/server/access.js';
import {
  countRecipients,
  emptyBroadcast,
  getBroadcast,
  listTemplates,
  previewBroadcast
} from '#lib/server/broadcasts.js';
import { smsBodyBudget } from '#lib/server/sms/templates.js';
import type { PageServerLoad } from './$types';

/**
 * The composer's reads. The writes are the remote forms in `composer.remote.ts`.
 * The segment of a broadcast that does not exist yet is `new`.
 */
const NEW = 'new';

/**
 * The septets a text has left. Its offer link and promo code come out of the
 * same 160, and the link's host is longer on a preview than in production.
 */
const budget = (restaurantName: string, origin: string, offer?: { promoCode: string | null }) =>
  smsBodyBudget({
    restaurantName,
    origin,
    hasOffer: offer !== undefined,
    promoCode: offer?.promoCode
  });

export const load = (async ({ locals, params, url }) => {
  const rest = restaurantOf({ locals, params });
  const isNew = params.campaignId === NEW;
  const broadcast = isNew ? emptyBroadcast() : await getBroadcast(rest.id, params.campaignId);
  if (!broadcast) error(404, 'That campaign no longer exists.');

  const [all, recipients, previewHtml] = await Promise.all([
    listTemplates(rest.id),
    // By this broadcast's saved channels, the rule `startBroadcast` sends by.
    countRecipients(rest.id, { channels: broadcast.channels }),
    isNew ? '' : previewBroadcast(rest.id, broadcast, url.origin)
  ]);
  const templates = all.filter((t) => t.campaignId === null);

  return {
    /** What the forms post as the campaign: the id, or `new` until the first save. */
    campaignId: params.campaignId,
    broadcast,
    templates,
    recipients,
    previewHtml,
    timezone: rest.timezone,
    redemption: rest.redemption,
    // Per template, so the counter follows the picker without a round trip. A
    // template missing from the map (just added) is priced at the longest code.
    smsBudget: {
      withoutOffer: budget(rest.name, url.origin),
      withOfferFloor: budget(rest.name, url.origin, { promoCode: 'X'.repeat(16) }),
      byTemplate: Object.fromEntries(templates.map((t) => [t.id, budget(rest.name, url.origin, t)]))
    }
  };
}) satisfies PageServerLoad;
