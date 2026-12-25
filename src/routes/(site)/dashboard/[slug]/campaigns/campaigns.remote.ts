import { query } from '$app/server';
import * as v from 'valibot';
import { listAutomations } from '#lib/server/automations.js';
import { audienceSize } from '#lib/server/broadcasts.js';
import { getCampaign, listCampaigns, listGifts } from '#lib/server/campaigns.js';
import { configuredChannels } from '#lib/server/eligibility.js';
import { requireRestaurant } from '#lib/server/guards.js';

/** The Campaigns page: the automations, every one-off campaign and the gift library. */
export const getCampaigns = query(v.pipe(v.string(), v.minLength(1)), async (slug) => {
  const r = await requireRestaurant(slug);
  const [campaigns, automations, library, audience] = await Promise.all([
    listCampaigns(r),
    listAutomations(r.id),
    listGifts(r.id, null, { retired: true }),
    // Everyone reachable on either channel: who a new campaign could write to today.
    audienceSize(r.id, 'both'),
  ]);
  const open = configuredChannels();
  const broadcasts = campaigns.filter((c) => c.type === 'broadcast');
  // A sending campaign's countdown, from its live run. Rare, so one read each.
  const sending = await Promise.all(
    broadcasts
      .filter((c) => c.status === 'sending')
      .map(async (c) => {
        const run = (await getCampaign(r, c.id))?.runs.find((x) => x.status === 'running');
        return [
          c.id,
          run ? { planned: run.plannedRecipients, owed: run.owed ?? 0 } : null,
        ] as const;
      }),
  );
  const progress = new Map(sending);
  return {
    automations: automations.map((a) => {
      const summary = campaigns.find((c) => c.id === a.campaignId);
      return {
        type: a.type,
        active: a.active,
        channels: a.channels,
        gifts: a.gifts.map((g) => g.description),
        issued: summary?.issued ?? 0,
        used: summary?.used ?? 0,
        rate: summary?.rate ?? null,
      };
    }),
    broadcasts: broadcasts.map((c) => ({ ...c, progress: progress.get(c.id) ?? null })),
    library,
    audience,
    sendable: open.email || open.sms,
    redemption: r.redemption,
    timezone: r.timezone,
  };
});
