import { restaurantOf } from '#lib/server/access.js';
import { countRecipients, listBroadcasts, listTemplates } from '#lib/server/broadcasts.js';
import { automationCards } from '#lib/server/campaign-stats.js';
import { countsFor, listPartners, sourceCounts } from '#lib/server/partners.js';
import type { PageServerLoad } from './$types';

/** The writes are the offer library's remote forms in `campaigns.remote.ts`. */
export const load = (async ({ locals, params }) => {
  const rest = restaurantOf({ locals, params });
  const [broadcasts, templates, recipients, automations, partners] = await Promise.all([
    listBroadcasts(rest.id),
    listTemplates(rest.id),
    // The whole opted-in list; the composer counts per broadcast instead.
    countRecipients(rest.id),
    automationCards(rest.id, rest.redemption),
    listPartners(rest.id)
  ]);

  // Live partner codes only; retired ones are the admin's to see.
  const live = partners.filter((p) => p.retiredAt === null);
  const welcomeId = automations.find((a) => a.type === 'welcome')?.campaignId;
  const counts = live.length ? await sourceCounts(rest.id, welcomeId, rest.redemption) : new Map();

  return {
    automations,
    broadcasts,
    // The library: templates no automation owns.
    templates: templates.filter((t) => t.campaignId === null),
    recipients,
    timezone: rest.timezone,
    redemption: rest.redemption,
    partners: live.map((p) => ({
      key: p.key,
      name: p.name,
      pdfReady: p.qrPdfKey !== null,
      ...countsFor(counts, p.id)
    }))
  };
}) satisfies PageServerLoad;
