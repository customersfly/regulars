import { parseRedemption, redeemsOnline, type Redemption } from '$lib/redemption';
import { EMAIL_RE, isHttpUrl, isValidTimeZone, parsePromoCode, slugProblem } from './validation';
import { readLogoUpload, type LogoUpload } from './logos';

/**
 * Parsing and validation for the two admin restaurant forms. Two parsers, not
 * one with a flag: the settings form holds the provisioning facts alone, and a
 * parser that could read the owner's fields is a form a crafted post could
 * write them through.
 */

const MESSAGES = {
  name: 'Please enter the restaurant name.',
  redemption: 'Please choose how guests redeem their offer.',
  timezone: 'Please choose a valid timezone.'
};

export interface RestaurantFormValues {
  name: string;
  slug: string;
  offerDescription: string;
  welcomePromoCode: string;
  redemption: string;
  orderingUrl: string;
  timezone: string;
  contactEmail: string;
  googleReviewUrl: string;
  googlePlaceId: string;
  address: string;
}

export interface ParsedRestaurantForm {
  values: RestaurantFormValues;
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

function str(formData: FormData, key: string): string {
  return (formData.get(key)?.toString() ?? '').trim();
}

/** The create form: every field a new restaurant is provisioned with. */
export function parseRestaurantForm(formData: FormData): ParsedRestaurantForm {
  const values: RestaurantFormValues = {
    name: str(formData, 'name'),
    slug: str(formData, 'slug').toLowerCase(),
    offerDescription: str(formData, 'offerDescription'),
    welcomePromoCode: str(formData, 'welcomePromoCode'),
    redemption: str(formData, 'redemption'),
    orderingUrl: str(formData, 'orderingUrl'),
    timezone: str(formData, 'timezone'),
    contactEmail: str(formData, 'contactEmail').toLowerCase(),
    googleReviewUrl: str(formData, 'googleReviewUrl'),
    googlePlaceId: str(formData, 'googlePlaceId'),
    address: str(formData, 'address')
  };

  const logo = readLogoUpload(formData.get('logo'));
  const promo = parsePromoCode(values.welcomePromoCode);
  const redemption = parseRedemption(values.redemption);

  let message: string | null = null;
  if (!values.name) message = MESSAGES.name;
  else if (slugProblem(values.slug)) message = slugProblem(values.slug);
  else if (!values.offerDescription) message = 'Please describe the welcome offer.';
  else if (promo.message) message = promo.message;
  else if (!redemption) message = MESSAGES.redemption;
  else if (redeemsOnline(redemption) && !values.orderingUrl) {
    // Required whenever the offer has an online door; in-store-only may leave it empty.
    message = "Please enter the link to the restaurant's online ordering site.";
  } else if (values.orderingUrl && !isHttpUrl(values.orderingUrl)) {
    // Refused in every mode: a later switch to online must not inherit a broken link.
    message = 'The ordering site link must be a full http(s) address.';
  } else if (!isValidTimeZone(values.timezone)) message = MESSAGES.timezone;
  else if (values.contactEmail && !EMAIL_RE.test(values.contactEmail)) {
    message = 'Please enter a valid reply-to address.';
  } else if (logo.status === 'invalid') message = logo.message;

  return {
    values,
    logo,
    message,
    parsed: {
      name: values.name,
      slug: values.slug,
      offerDescription: values.offerDescription,
      welcomePromoCode: promo.code,
      // The fallback only ever reaches a failure payload nobody writes.
      redemption: redemption ?? 'online',
      orderingUrl: values.orderingUrl || null,
      timezone: values.timezone,
      contactEmail: values.contactEmail || null,
      googleReviewUrl: values.googleReviewUrl || null,
      googlePlaceId: values.googlePlaceId || null,
      address: values.address || null
    }
  };
}

export interface RestaurantSettingsValues {
  name: string;
  redemption: string;
  timezone: string;
  googleReviewUrl: string;
  googlePlaceId: string;
  address: string;
}

export interface ParsedRestaurantSettings {
  values: RestaurantSettingsValues;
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
  const values: RestaurantSettingsValues = {
    name: str(formData, 'name'),
    redemption: str(formData, 'redemption'),
    timezone: str(formData, 'timezone'),
    googleReviewUrl: str(formData, 'googleReviewUrl'),
    googlePlaceId: str(formData, 'googlePlaceId'),
    address: str(formData, 'address')
  };

  const redemption = parseRedemption(values.redemption);

  let message: string | null = null;
  if (!values.name) message = MESSAGES.name;
  else if (!redemption) message = MESSAGES.redemption;
  else if (!isValidTimeZone(values.timezone)) message = MESSAGES.timezone;

  return {
    values,
    message,
    parsed: {
      name: values.name,
      redemption: redemption ?? 'online',
      timezone: values.timezone,
      googleReviewUrl: values.googleReviewUrl || null,
      googlePlaceId: values.googlePlaceId || null,
      address: values.address || null
    }
  };
}
