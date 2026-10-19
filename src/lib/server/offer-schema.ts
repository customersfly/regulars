import * as v from 'valibot';
import { parseOfferLink, parsePromoCode } from './validation';

/**
 * What an offer says, as every offer form posts it: the library's, an
 * automation set's and the composer's "New offer". Spread into each form's
 * `v.object`; the output is an `OfferValues`. The code and link keep
 * `parsePromoCode`'s and `parseOfferLink`'s words.
 */
export const offerEntries = {
  description: v.pipe(v.string(), v.trim(), v.nonEmpty('Please describe the offer.')),
  promoCode: v.pipe(
    v.string(),
    v.rawTransform(({ dataset, addIssue, NEVER }) => {
      const { code, message } = parsePromoCode(dataset.value);
      if (message) {
        addIssue({ message });
        return NEVER;
      }
      return code;
    })
  ),
  /**
   * No Link field at all means "leave it" (undefined): a restaurant without an
   * online door is never shown one. Empty means "back to the ordering site".
   */
  orderingUrl: v.optional(
    v.pipe(
      v.string(),
      v.rawTransform(({ dataset, addIssue, NEVER }) => {
        const { url, message } = parseOfferLink(dataset.value);
        if (message) {
          addIssue({ message });
          return NEVER;
        }
        return url;
      })
    )
  )
};

/** An offer's fields as the browser posts them. */
export type OfferFields = v.InferInput<v.ObjectSchema<typeof offerEntries, undefined>>;
