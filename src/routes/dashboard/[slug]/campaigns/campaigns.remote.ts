import * as v from 'valibot';
import { invalid } from '@sveltejs/kit';
import { form } from '$app/server';
import { ownerRestaurant } from '#lib/server/access.js';
import { createTemplate, deleteTemplate } from '#lib/server/broadcasts.js';
import { offerEntries } from '#lib/server/offer-schema.js';

/**
 * The offer library's writes. Each form carries the restaurant's slug as a
 * hidden field and re-authorizes it through `ownerRestaurant`; the hook leaves
 * remote calls to the function.
 */

/** Also posted by the composer's "New offer", which then attaches the returned id. */
export const addTemplate = form(
  v.object({
    slug: v.string(),
    name: v.pipe(v.string(), v.trim(), v.nonEmpty('Please name the offer.')),
    ...offerEntries
  }),
  async ({ slug, name, description, promoCode, orderingUrl = null }) => {
    const rest = await ownerRestaurant(slug);
    const templateId = await createTemplate(rest.id, { name, description, promoCode, orderingUrl });
    return { templateId };
  }
);

/** Scoped to the restaurant inside `deleteTemplate`, so another's id matches nothing. */
export const removeTemplate = form(
  v.object({ slug: v.string(), templateId: v.string() }),
  async ({ slug, templateId }) => {
    const rest = await ownerRestaurant(slug);
    if (!(await deleteTemplate(rest.id, templateId))) {
      invalid('That offer is attached to a one-time campaign, so it cannot be deleted.');
    }
    return { removed: true as const };
  }
);
