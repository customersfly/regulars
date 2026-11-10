import { error } from '@sveltejs/kit';
import { restaurantOf } from '#lib/server/access.js';
import {
  countRecipients,
  emptyBroadcast,
  getBroadcast,
  listTemplates,
  NEW,
  previewBroadcast,
  smsBudget
} from '#lib/server/broadcasts.js';
import type { PageServerLoad } from './$types';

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
    broadcast,
    templates,
    recipients,
    previewHtml,
    timezone: rest.timezone,
    redemption: rest.redemption,
    // Per template, so the counter follows the picker without a round trip. A
    // template missing from the map (just added) is priced at the longest code.
    smsBudget: {
      withoutOffer: smsBudget(rest.name, url.origin),
      withOfferFloor: smsBudget(rest.name, url.origin, { promoCode: 'X'.repeat(16) }),
      byTemplate: Object.fromEntries(
        templates.map((t) => [t.id, smsBudget(rest.name, url.origin, t)])
      )
    }
  };
}) satisfies PageServerLoad;
