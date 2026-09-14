import { parseRedemption, redeemsOnline, type Redemption } from '$lib/redemption';
import { EMAIL_RE, isHttpUrl, isValidTimeZone, parsePromoCode, slugProblem } from './validation';
import { readLogoUpload, type LogoUpload } from './logos';

/**
 * Parsing and validation for the two admin restaurant forms.
 *
 * They are two parsers rather than one with a flag, because they do not
 * describe the same restaurant. The create form collects everything a new
 * restaurant needs, and the settings form holds the provisioning facts alone —
 * once a restaurant exists, its welcome offers, ordering site, reply-to address
 * and logo are the owner's, edited on their dashboard (decisions.md §54). A
 * settings parser that could read those fields is a settings form that could
 * write them, and a crafted post would be a second editor for each.
 *
 * The rules both apply — name, redemption, timezone — share their messages, so
 * the two cannot drift apart on what counts as a valid restaurant.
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
    // Free text: the Places picker fills it, but an admin may need a suite
    // number or a mailing address the listing doesn't carry.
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
    // Required whenever the link has an "Order online" door: that door lands
    // here via /go, so a restaurant without one has nowhere to send its
    // guests. An in-store-only restaurant may leave it empty — its link
    // opens the hosted page and never redirects anywhere.
    message = "Please enter the link to the restaurant's online ordering site.";
  } else if (values.orderingUrl && !isHttpUrl(values.orderingUrl)) {
    // A present-but-broken address is refused in every mode: an in-store
    // restaurant that later turns online on must not inherit one /go cannot
    // redirect to.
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
      // 'online' only reaches the row when `message` is null, and then only
      // because `redemption` parsed; the fallback keeps the type honest for
      // the failure payload nobody writes to the database.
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
 * The settings form: the provisioning facts, and nothing an owner edits.
 *
 * It never reads `slug`, `orderingUrl`, `contactEmail`, the welcome offer or a
 * logo, so no post can reach them through this form however it is crafted —
 * the save writes `parsed` as it stands.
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
