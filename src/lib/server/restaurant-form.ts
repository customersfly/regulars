import * as v from 'valibot';
import { REDEMPTION_MODES } from '#lib/redemption.js';
import { EMAIL_RE, isHttpUrl, isValidTimeZone, parsePromoCode, slugProblem } from './validation';

/**
 * The two admin restaurant forms' schemas. Two schemas, not one with a flag:
 * the settings form holds the provisioning facts alone, and a schema that
 * could read the owner's fields is a form a crafted post could write them
 * through. What depends on stored data or on another field (an ordering site
 * the mode needs, a usable logo) is checked by the form's handler.
 */

const MESSAGES = {
  name: 'Please enter the restaurant name.',
  redemption: 'Please choose how guests redeem their offer.',
  timezone: 'Please choose a valid timezone.',
  reviewUrl: 'The Google review link must be a full http(s) address.'
};

/** Every text input posts a string, possibly empty, trimmed here. */
const text = v.pipe(v.string(), v.trim());

/** An optional field left empty is stored as none. */
const orNull = v.transform((value: string) => value || null);

/** Refuses with `problem`'s message when it names one. */
const refuse = (problem: (value: string) => string | null) =>
  v.rawCheck<string>(({ dataset, addIssue }) => {
    const message = dataset.typed ? problem(dataset.value) : null;
    if (message) addIssue({ message });
  });

/** Empty, or an absolute http(s) address: the only thing a redirect may send a guest to. */
const httpOrEmpty = (message: string) => v.check((url: string) => !url || isHttpUrl(url), message);

const name = v.pipe(v.string(MESSAGES.name), v.trim(), v.nonEmpty(MESSAGES.name));
/** How guests use the offer; decides whether an ordering site is required. */
const redemption = v.picklist(REDEMPTION_MODES, MESSAGES.redemption);
/** Strict IANA, so a zone that would render as UTC is never saved. */
const timezone = v.pipe(text, v.check(isValidTimeZone, MESSAGES.timezone));

/** The Google listing's facts, which both forms carry. */
const listing = {
  /** Every review request's `/review/{token}` redirects here. */
  googleReviewUrl: v.pipe(text, httpOrEmpty(MESSAGES.reviewUrl), orNull),
  googlePlaceId: v.pipe(text, orNull),
  address: v.pipe(text, orNull)
};

/** The create form: every field a new restaurant is provisioned with. */
export const restaurantForm = v.object({
  name,
  slug: v.pipe(text, v.toLowerCase(), refuse(slugProblem)),
  offerDescription: v.pipe(text, v.nonEmpty('Please describe the welcome offer.')),
  /** The welcome offer's optional checkout promo code; null means none. */
  welcomePromoCode: v.pipe(
    text,
    v.toUpperCase(),
    refuse((code) => parsePromoCode(code).message),
    orNull
  ),
  redemption,
  // Refused in every mode when present: a later switch to online must not
  // inherit a broken link. Required only with an online door (the handler).
  orderingUrl: v.pipe(
    text,
    httpOrEmpty('The ordering site link must be a full http(s) address.'),
    orNull
  ),
  timezone,
  contactEmail: v.pipe(
    text,
    v.toLowerCase(),
    v.check((email) => !email || EMAIL_RE.test(email), 'Please enter a valid reply-to address.'),
    orNull
  ),
  ...listing,
  // An empty file input posts nothing; `readLogoUpload` checks what is posted.
  logo: v.optional(v.file('Logo must be a PNG, JPEG or WebP image.'))
});

/**
 * The settings form: the provisioning facts, and nothing an owner edits. It
 * has no `slug`, `orderingUrl`, `contactEmail`, welcome offer or logo, and an
 * object schema drops keys it does not name, so no crafted post can reach them.
 */
export const restaurantSettings = v.object({ name, redemption, timezone, ...listing });

export type RestaurantFormInput = v.InferInput<typeof restaurantForm>;
export type RestaurantSettingsInput = v.InferInput<typeof restaurantSettings>;
