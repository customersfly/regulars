import { parseRedemption, redeemsOnline, type Redemption } from '$lib/redemption';
import { EMAIL_RE, isHttpUrl, isValidTimeZone, parsePromoCode, slugProblem } from './validation';
import { readLogoUpload, type LogoUpload } from './logos';

/**
 * Parsing and validation shared by the create and edit restaurant forms, so
 * the two can't drift apart on what counts as a valid restaurant.
 */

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

/**
 * `includeSlug` is false on the edit form: the slug is printed on table QR
 * codes, so it is set once at creation and never accepted again.
 */
export function parseRestaurantForm(
  formData: FormData,
  options: {
    includeSlug: boolean;
    existingSlug?: string;
  }
): ParsedRestaurantForm {
  const values: RestaurantFormValues = {
    name: str(formData, 'name'),
    slug: options.includeSlug ? str(formData, 'slug').toLowerCase() : (options.existingSlug ?? ''),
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
  if (!values.name) message = 'Please enter the restaurant name.';
  else if (options.includeSlug && slugProblem(values.slug)) message = slugProblem(values.slug);
  else if (!values.offerDescription) message = 'Please describe the welcome offer.';
  else if (promo.message) message = promo.message;
  else if (!redemption) message = 'Please choose how guests redeem their offer.';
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
  } else if (!isValidTimeZone(values.timezone)) message = 'Please choose a valid timezone.';
  else if (values.contactEmail && !EMAIL_RE.test(values.contactEmail)) {
    message = 'Please enter a valid contact email address.';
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
