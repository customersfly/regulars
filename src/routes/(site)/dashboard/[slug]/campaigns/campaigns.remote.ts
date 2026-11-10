import { invalid } from '@sveltejs/kit';
import * as v from 'valibot';
import { text } from '#lib/server/validation.js';
import { ownerForm } from '#lib/server/access.js';
import { OFFER_FIELDS, offerFromForm } from '#lib/server/automations.js';
import { createTemplate, deleteTemplate } from '#lib/server/broadcasts.js';

// Also posted by the composer's "New offer", which then attaches the returned id.
export const addTemplate = ownerForm(
  v.object({ name: text, ...OFFER_FIELDS }),
  async (rest, { name, ...offer }) => {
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
export const removeTemplate = ownerForm(v.object({ id: v.string() }), async (rest, { id }) => {
  if (!(await deleteTemplate(rest.id, id))) {
    invalid('That offer is attached to a one-time campaign, so it cannot be deleted.');
  }
  return { removed: true as const };
});
