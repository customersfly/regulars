import { parseRedemption, redeemsOnline, type Redemption } from '$lib/redemption';
import { EMAIL_RE, isHttpUrl, isValidTimeZone, parsePromoCode, slugProblem } from './validation';
import { readLogoUpload, type LogoUpload } from './logos';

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
  timezone: 'Please choose a valid timezone.'
};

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
    timezone: string;
    contactEmail: string | null;
    googleReviewUrl: string | null;
    googlePlaceId: string | null;
    address: string | null;
  };
}

/** A field, trimmed; absent is empty. */
function str(formData: FormData, key: string): string {
  return (formData.get(key)?.toString() ?? '').trim();
}

/** The create form: every field a new restaurant is provisioned with. */
export function parseRestaurantForm(formData: FormData): ParsedRestaurantForm {
  const name = str(formData, 'name');
  const slug = str(formData, 'slug').toLowerCase();
  const offerDescription = str(formData, 'offerDescription');
  const promo = parsePromoCode(str(formData, 'welcomePromoCode'));
  const redemption = parseRedemption(str(formData, 'redemption'));
  const orderingUrl = str(formData, 'orderingUrl');
  const timezone = str(formData, 'timezone');
  const contactEmail = str(formData, 'contactEmail').toLowerCase();
  const logo = readLogoUpload(formData.get('logo'));

  let message: string | null = null;
  if (!name) message = MESSAGES.name;
  else if (slugProblem(slug)) message = slugProblem(slug);
  else if (!offerDescription) message = 'Please describe the welcome offer.';
  else if (promo.message) message = promo.message;
  else if (!redemption) message = MESSAGES.redemption;
  else if (redeemsOnline(redemption) && !orderingUrl) {
    // Required whenever the offer has an online door; in-store-only may leave it empty.
    message = "Please enter the link to the restaurant's online ordering site.";
  } else if (orderingUrl && !isHttpUrl(orderingUrl)) {
    // Refused in every mode: a later switch to online must not inherit a broken link.
    message = 'The ordering site link must be a full http(s) address.';
  } else if (!isValidTimeZone(timezone)) message = MESSAGES.timezone;
  else if (contactEmail && !EMAIL_RE.test(contactEmail)) {
    message = 'Please enter a valid reply-to address.';
  } else if (logo.status === 'invalid') message = logo.message;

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
      timezone,
      contactEmail: contactEmail || null,
      googleReviewUrl: str(formData, 'googleReviewUrl') || null,
      googlePlaceId: str(formData, 'googlePlaceId') || null,
      address: str(formData, 'address') || null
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
 * never reads `slug`, `orderingUrl`, `contactEmail`, the welcome offer or a
 * logo, so no crafted post can reach them.
 */
export function parseRestaurantSettings(formData: FormData): ParsedRestaurantSettings {
  const name = str(formData, 'name');
  const redemption = parseRedemption(str(formData, 'redemption'));
  const timezone = str(formData, 'timezone');

  let message: string | null = null;
  if (!name) message = MESSAGES.name;
  else if (!redemption) message = MESSAGES.redemption;
  else if (!isValidTimeZone(timezone)) message = MESSAGES.timezone;

  return {
    message,
    parsed: {
      name,
      redemption: redemption ?? 'online',
      timezone,
      googleReviewUrl: str(formData, 'googleReviewUrl') || null,
      googlePlaceId: str(formData, 'googlePlaceId') || null,
      address: str(formData, 'address') || null
    }
  };
}
