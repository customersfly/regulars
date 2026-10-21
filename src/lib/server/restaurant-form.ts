import { parseRedemption, redeemsOnline, type Redemption } from '$lib/redemption';
import {
  EMAIL_RE,
  isHttpUrl,
  isValidTimeZone,
  parsePromoCode,
  slugProblem,
  formText
} from './validation';
import { toE164 } from './sms/phone';
import { readLogoUpload, type LogoUpload } from './uploads';

/**
 * Parsing and validation for the two admin restaurant forms. Two parsers, not
 * one with a flag: the settings form holds the provisioning facts alone, and a
 * parser that could read the owner's fields is a form a crafted post could
 * write them through. Neither echoes what was typed: both pages keep their own
 * field state across a refused submit.
 */

const MESSAGES = {
  name: 'Please enter the restaurant name.',
  redemption: 'Please choose how guests redeem their offer.',
  timezone: 'Please choose a valid timezone.',
  reviewUrl: 'The Google review link must be a full http(s) address.'
};

/** The Google listing's facts, which both forms carry. */
function listingFields(formData: FormData) {
  return {
    googleReviewUrl: formText(formData, 'googleReviewUrl') || null,
    googlePlaceId: formText(formData, 'googlePlaceId') || null,
    address: formText(formData, 'address') || null
  };
}

/** Every review request's `/review/{token}` redirects here, so only http(s) will do. */
const badReviewUrl = (url: string | null) => url !== null && !isHttpUrl(url);

export interface ParsedRestaurantForm {
  logo: LogoUpload;
  /** Null when everything validates. */
  message: string | null;
  parsed: {
    name: string;
    slug: string;
    offerDescription: string;
    /** The welcome offer's optional checkout promo code; null means none. */
    welcomePromoCode: string | null;
    /** How guests use the offer; decides whether `orderingUrl` is required. */
    redemption: Redemption;
    /** Null only for an in-store-only restaurant, which has no use for one. */
    orderingUrl: string | null;
    /** The call door's number as E.164; null means no call door. */
    orderingPhone: string | null;
    timezone: string;
    contactEmail: string | null;
    googleReviewUrl: string | null;
    googlePlaceId: string | null;
    address: string | null;
  };
}

/** The create form: every field a new restaurant is provisioned with. */
export function parseRestaurantForm(formData: FormData): ParsedRestaurantForm {
  const name = formText(formData, 'name');
  const slug = formText(formData, 'slug').toLowerCase();
  const offerDescription = formText(formData, 'offerDescription');
  const promo = parsePromoCode(formText(formData, 'welcomePromoCode'));
  const redemption = parseRedemption(formText(formData, 'redemption'));
  const orderingUrl = formText(formData, 'orderingUrl');
  const typedPhone = formText(formData, 'orderingPhone');
  const orderingPhone = toE164(typedPhone);
  const timezone = formText(formData, 'timezone');
  const contactEmail = formText(formData, 'contactEmail').toLowerCase();
  const listing = listingFields(formData);
  const logo = readLogoUpload(formData.get('logo'));
  const badSlug = slugProblem(slug);

  let message: string | null = null;
  if (!name) message = MESSAGES.name;
  else if (badSlug) message = badSlug;
  else if (!offerDescription) message = 'Please describe the welcome offer.';
  else if (promo.message) message = promo.message;
  else if (!redemption) message = MESSAGES.redemption;
  else if (redeemsOnline(redemption) && !orderingUrl) {
    // Required whenever the offer has an online door; in-store-only may leave it empty.
    message = "Please enter the link to the restaurant's online ordering site.";
  } else if (orderingUrl && !isHttpUrl(orderingUrl)) {
    // Refused in every mode: a later switch to online must not inherit a broken link.
    message = 'The ordering site link must be a full http(s) address.';
  } else if (typedPhone && !orderingPhone) {
    // Optional in every mode; a number that will not dial is refused rather than stored.
    message = 'Please enter a valid phone number for orders, with the area code.';
  } else if (!isValidTimeZone(timezone)) message = MESSAGES.timezone;
  else if (contactEmail && !EMAIL_RE.test(contactEmail)) {
    message = 'Please enter a valid reply-to address.';
  } else if (badReviewUrl(listing.googleReviewUrl)) message = MESSAGES.reviewUrl;
  else if (logo.status === 'invalid') message = logo.message;

  return {
    logo,
    message,
    parsed: {
      name,
      slug,
      offerDescription,
      welcomePromoCode: promo.code,
      // The fallback only ever reaches a refused form, which writes nothing.
      redemption: redemption ?? 'online',
      orderingUrl: orderingUrl || null,
      orderingPhone,
      timezone,
      contactEmail: contactEmail || null,
      ...listing
    }
  };
}

export interface ParsedRestaurantSettings {
  /** Null when everything validates. */
  message: string | null;
  /** Exactly the columns the settings save writes, and no others. */
  parsed: {
    name: string;
    redemption: Redemption;
    timezone: string;
    googleReviewUrl: string | null;
    googlePlaceId: string | null;
    address: string | null;
  };
}

/**
 * The settings form: the provisioning facts, and nothing an owner edits. It
 * never reads `slug`, `orderingUrl`, `orderingPhone`, `contactEmail`, the
 * welcome offer or a logo, so no crafted post can reach them.
 */
export function parseRestaurantSettings(formData: FormData): ParsedRestaurantSettings {
  const name = formText(formData, 'name');
  const redemption = parseRedemption(formText(formData, 'redemption'));
  const timezone = formText(formData, 'timezone');
  const listing = listingFields(formData);

  let message: string | null = null;
  if (!name) message = MESSAGES.name;
  else if (!redemption) message = MESSAGES.redemption;
  else if (!isValidTimeZone(timezone)) message = MESSAGES.timezone;
  else if (badReviewUrl(listing.googleReviewUrl)) message = MESSAGES.reviewUrl;

  return {
    message,
    parsed: {
      name,
      redemption: redemption ?? 'online',
      timezone,
      ...listing
    }
  };
}
