import { error, invalid, redirect } from '@sveltejs/kit';
import { form, getRequestEvent, query } from '$app/server';
import * as v from 'valibot';
import {
  audienceSize,
  cancelBroadcast,
  deleteDraft,
  saveBroadcast,
  scheduleBroadcast,
  sendNow,
  START_MESSAGES,
} from '#lib/server/broadcasts.js';
import { getCampaign, listGifts } from '#lib/server/campaigns.js';
import type { Channels } from '#lib/server/db/schema.js';
import { requireRestaurant, requireUser } from '#lib/server/guards.js';
import { refuse } from '#lib/server/refuse.js';
import { BATCH_BUDGET_MS } from '#lib/server/runs.js';
import { smsBodyBudget } from '#lib/server/sms/templates.js';
import { sendTestEmail, TEST_SEND_MESSAGES } from '#lib/server/test-send.js';
import { broadcastPreview } from '../previews.server.js';

/** The `[campaignId]` that opens an empty composer. */
const NEW = 'new';

const text = v.optional(v.string(), '');
const slug = v.pipe(v.string(), v.minLength(1));
const id = v.pipe(v.string(), v.minLength(1));
const channels = v.picklist(['email', 'both', 'sms']);
const origin = () => new URL(getRequestEvent().request.url).origin;
const listPath = (s: string) => `/dashboard/${s}/campaigns`;

/** The composer's campaign (none for a new one), the library it may attach and who it would reach. */
export const getComposer = query(v.object({ slug, id }), async (args) => {
  const r = await requireRestaurant(args.slug);
  const [campaign, library, email, sms, both] = await Promise.all([
    args.id === NEW ? null : getCampaign(r, args.id),
    listGifts(r.id, null),
    audienceSize(r.id, 'email'),
    audienceSize(r.id, 'sms'),
    audienceSize(r.id, 'both'),
  ]);
  if (args.id !== NEW && campaign?.type !== 'broadcast') {
    error(404, 'That campaign was not found.');
  }
  const budget = (promoCode?: string | null) =>
    smsBodyBudget({
      restaurantName: r.name,
      origin: origin(),
      hasOffer: promoCode !== undefined,
      promoCode,
    });
  return {
    campaign: campaign ?? null,
    library: library.map((g) => ({
      id: g.id,
      name: g.name,
      description: g.description,
      promoCode: g.promoCode,
    })),
    audience: { email, sms, both } satisfies Record<Channels, number>,
    // Room left for the owner's words in one text, with each gift's code and link around them.
    smsBudget: {
      none: budget(),
      byGift: Object.fromEntries(library.map((g) => [g.id, budget(g.promoCode)])),
    },
    restaurantName: r.name,
    timezone: r.timezone,
    redemption: r.redemption,
  };
});

/** The email and text exactly as a guest would get them, from what the composer holds now. */
export const previewCampaign = query(
  v.object({
    slug,
    channels,
    subject: v.pipe(v.string(), v.maxLength(500)),
    body: v.pipe(v.string(), v.maxLength(8_000)),
    smsBody: v.pipe(v.string(), v.maxLength(1_000)),
    templateId: v.string(),
  }),
  async ({ slug: s, templateId, ...copy }) => {
    const r = await requireRestaurant(s);
    // Retired gifts too: a sent campaign's record shows the gift it carried.
    const gift = templateId
      ? (await listGifts(r.id, null, { retired: true })).find((g) => g.id === templateId)
      : undefined;
    return broadcastPreview(r, copy, gift ?? null, origin());
  },
);

export const saveCampaign = form(
  v.object({
    slug,
    id,
    name: text,
    channels: text,
    subject: text,
    body: text,
    smsBody: text,
    templateId: text,
  }),
  async ({ slug: s, id: campaignId, ...input }, issue) => {
    const r = await requireRestaurant(s);
    const isNew = campaignId === NEW;
    const saved = await saveBroadcast(r, input, origin(), isNew ? undefined : campaignId);
    if ('problems' in saved) refuse(issue, saved.problems);
    if (isNew) redirect(303, `${listPath(s)}/${saved.id}`);
    return { saved: true };
  },
);

/** The email as the composer holds it now, saved or not, to the person signed in. */
export const sendTest = form(
  v.object({ slug, channels, subject: text, body: text, templateId: text }),
  async ({ slug: s, ...draft }) => {
    const user = requireUser();
    const r = await requireRestaurant(s);
    const outcome = await sendTestEmail(r, draft, user.email, origin());
    if (outcome.status === 'refused') invalid(TEST_SEND_MESSAGES[outcome.reason]);
    return { to: user.email };
  },
);

export const sendCampaign = form(v.object({ slug, id }), async (args) => {
  const r = await requireRestaurant(args.slug);
  const outcome = await sendNow(r, args.id, {
    origin: origin(),
    deadline: Date.now() + BATCH_BUDGET_MS,
  });
  if (outcome.status === 'refused') invalid(START_MESSAGES[outcome.reason]);
  return { recipients: outcome.status === 'started' ? outcome.recipients : 0 };
});

export const scheduleCampaign = form(v.object({ slug, id, when: text }), async (args, issue) => {
  const r = await requireRestaurant(args.slug);
  const outcome = await scheduleBroadcast(r, args.id, args.when);
  if (outcome.status === 'refused') {
    const message = START_MESSAGES[outcome.reason];
    const onTime = outcome.reason === 'invalid-time' || outcome.reason === 'past-schedule';
    invalid(onTime ? issue.when(message) : message);
  }
  return { scheduled: true };
});

export const cancelCampaign = form(v.object({ slug, id }), async (args) => {
  const r = await requireRestaurant(args.slug);
  if (!(await cancelBroadcast(r.id, args.id))) {
    invalid('This campaign has already finished or been stopped.');
  }
  return { cancelled: true };
});

export const deleteCampaign = form(v.object({ slug, id }), async (args) => {
  const r = await requireRestaurant(args.slug);
  if (!(await deleteDraft(r.id, args.id))) {
    invalid('Only a draft can be deleted. This one has been scheduled or sent.');
  }
  redirect(303, listPath(args.slug));
});
