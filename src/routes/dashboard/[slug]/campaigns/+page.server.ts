import { fail } from '@sveltejs/kit';
import { restaurantOf } from '$lib/server/access';
import { offerFromForm } from '$lib/server/automations';
import {
  countRecipients,
  createTemplate,
  deleteTemplate,
  listBroadcasts,
  listTemplates
} from '$lib/server/broadcasts';
import { automationCards } from '$lib/server/campaign-stats';
import { countsFor, listPartners, sourceCounts } from '$lib/server/partners';
import { formText } from '$lib/server/validation';
import type { Actions, PageServerLoad } from './$types';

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

export const actions = {
  // Also posted by the composer's "New offer", which then attaches the returned id.
  addTemplate: async ({ locals, params, request }) => {
    const rest = restaurantOf({ locals, params });
    const formData = await request.formData();
    const name = formText(formData, 'name');
    if (!name) return fail(400, { message: 'Please name the offer.' });
    const parsed = offerFromForm(formData);
    if ('message' in parsed) return fail(400, { message: parsed.message });

    const { description, promoCode = null, orderingUrl = null } = parsed.values;
    const templateId = await createTemplate(rest.id, {
      name,
      description,
      promoCode,
      orderingUrl
    });
    return { templateId };
  },

  removeTemplate: async ({ locals, params, request }) => {
    const rest = restaurantOf({ locals, params });
    const id = formText(await request.formData(), 'templateId');
    if (!(await deleteTemplate(rest.id, id))) {
      return fail(400, {
        message: 'That offer is attached to a one-time campaign, so it cannot be deleted.'
      });
    }
    return { removed: true as const };
  }
} satisfies Actions;
