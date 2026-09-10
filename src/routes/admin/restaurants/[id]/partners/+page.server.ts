import { fail } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { restaurantFromParams } from '$lib/server/admin-routes';
import { automationTotals } from '$lib/server/campaign-stats';
import { db } from '$lib/server/db';
import { campaign, restaurant } from '$lib/server/db/schema';
import {
  PARTNER_TYPE,
  createPartnerCampaign,
  findWelcomeCampaign,
  listPartnerCampaigns
} from '$lib/server/offers';
import { qrSvg } from '$lib/server/qr';
import { parseOfferLink, parsePromoCode, slugProblem } from '$lib/server/validation';
import type { Actions, PageServerLoad } from './$types';

/**
 * The partner signs of one restaurant: the branded signup pages that hang in
 * local businesses' windows, each with its own welcome offer so the restaurant
 * can see which partner brought which guests (decisions.md §52).
 *
 * Admin-only, and the `/admin` guard in hooks is the whole authorization story.
 * Creating a sign is admin work because we print it: the key is in the artwork
 * and cannot change afterwards, the same rule the restaurant's slug follows.
 * The owner edits what a sign *says* on their own campaigns page.
 */

/** The one column `restaurantFromParams` does not carry that a sign's rate needs. */
async function redemptionOf(id: string): Promise<string> {
  const [row] = await db
    .select({ redemption: restaurant.redemption })
    .from(restaurant)
    .where(eq(restaurant.id, id))
    .limit(1);
  return row?.redemption ?? 'online';
}

export const load: PageServerLoad = async (event) => {
  const rest = await restaurantFromParams(event);
  const [signs, welcome, redemption] = await Promise.all([
    listPartnerCampaigns(rest.id),
    // Prefills the create form: a sign nearly always hands out the restaurant's
    // own welcome offer, worded for that partner's customers.
    findWelcomeCampaign(rest.id),
    redemptionOf(rest.id)
  ]);

  const partners = await Promise.all(
    signs.map(async (sign) => ({
      key: sign.key,
      name: sign.name,
      description: sign.description,
      promoCode: sign.promoCode,
      status: sign.status,
      // The request origin, like every link the app hands out — never SITE_URL.
      url: `${event.url.origin}/${rest.slug}/vip/${sign.key}`,
      qr: qrSvg(`${event.url.origin}/${rest.slug}/vip/${sign.key}`),
      totals: await automationTotals({
        campaignId: sign.campaignId,
        timezone: rest.timezone,
        redemption
      })
    }))
  );

  return {
    partners,
    // Null when the restaurant has no welcome offer yet, which is the one state
    // in which a sign cannot be created — the page says so instead of failing
    // on submit.
    welcomeDescription: welcome?.description ?? null,
    redemption
  };
};

export const actions: Actions = {
  create: async (event) => {
    const rest = await restaurantFromParams(event);
    const formData = await event.request.formData();
    const name = (formData.get('name')?.toString() ?? '').trim();
    const key = (formData.get('key')?.toString() ?? '')
      .trim()
      .toLowerCase();
    const description = (formData.get('description')?.toString() ?? '').trim();
    const promo = parsePromoCode(formData.get('promoCode')?.toString() ?? '');
    const link = parseOfferLink(formData.get('orderingUrl')?.toString() ?? '');
    const values = { name, key, description, promoCode: promo.code ?? '', orderingUrl: link.url ?? '' };

    if (!name) return fail(400, { values, message: 'Give the partner business a name.' });
    // The same rules the restaurant slug follows, and for the same reason: this
    // segment is printed on the sign, and one that needs escaping in a URL is
    // one somebody will mistype off the artwork.
    const problem = slugProblem(key);
    if (problem) return fail(400, { values, message: problem.replace('URL name', 'sign address') });
    if (!description) return fail(400, { values, message: 'Describe the offer this sign hands out.' });
    if (promo.message) return fail(400, { values, message: promo.message });
    if (link.message) return fail(400, { values, message: link.message });

    const created = await createPartnerCampaign(rest.id, {
      key,
      name,
      description,
      promoCode: promo.code,
      orderingUrl: link.url
    });

    if (!created.ok) {
      return created.reason === 'key-taken'
        ? fail(409, {
            values,
            message: `This restaurant already has a sign at /${rest.slug}/vip/${key}. Pick another address.`
          })
        : fail(400, {
            values,
            message:
              'This restaurant has no welcome offer yet, so there is nothing for a sign to hand out. Add one on its settings page first.'
          });
    }

    return { created: name };
  },

  /**
   * Switches one sign on or off. The new state is derived from the stored row
   * rather than posted, so a stale page cannot flip it the wrong way — the
   * shape every toggle in the app follows.
   *
   * A sign switched off is not deleted and its URL does not die: the printed
   * sign keeps working and sends its guests to the ordinary signup page.
   */
  toggle: async (event) => {
    const rest = await restaurantFromParams(event);
    const key = (await event.request.formData()).get('key')?.toString() ?? '';
    const [row] = await db
      .select({ id: campaign.id, status: campaign.status, name: campaign.name })
      .from(campaign)
      .where(
        and(
          eq(campaign.restaurantId, rest.id),
          eq(campaign.type, PARTNER_TYPE),
          eq(campaign.key, key)
        )
      )
      .limit(1);
    if (!row) return fail(404, { message: 'There is no sign at that address.' });

    const status = row.status === 'active' ? 'draft' : 'active';
    await db.update(campaign).set({ status }).where(eq(campaign.id, row.id));
    return { toggled: row.name, active: status === 'active' };
  }
};
