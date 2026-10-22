import { invalid } from '@sveltejs/kit';
import { form } from '$app/server';
import * as v from 'valibot';
import { ownerRestaurant } from '#lib/server/access.js';
import { offerFromForm } from '#lib/server/automations.js';
import { createTemplate, deleteTemplate } from '#lib/server/broadcasts.js';

const text = v.pipe(v.optional(v.string(), ''), v.trim());

// Also posted by the composer's "New offer", which then attaches the returned id.
export const addTemplate = form(
  v.object({
    name: text,
    description: text,
    promoCode: text,
    // Left out, not emptied, by a form without a Link field.
    orderingUrl: v.optional(v.pipe(v.string(), v.trim()))
  }),
  async ({ name, ...offer }) => {
    const rest = await ownerRestaurant();
    if (!name) invalid('Please name the offer.');
    const parsed = offerFromForm(offer);
    if ('message' in parsed) invalid(parsed.message);

    const { description, promoCode = null, orderingUrl = null } = parsed.values;
    const templateId = await createTemplate(rest.id, {
      name,
      description,
      promoCode,
      orderingUrl
    });
    return { templateId };
  }
);

/** Per library offer: `removeTemplate.for(template.id)` posts its `id`. */
export const removeTemplate = form(v.object({ id: v.string() }), async ({ id }) => {
  const rest = await ownerRestaurant();
  if (!(await deleteTemplate(rest.id, id))) {
    invalid('That offer is attached to a one-time campaign, so it cannot be deleted.');
  }
  return { removed: true as const };
});
