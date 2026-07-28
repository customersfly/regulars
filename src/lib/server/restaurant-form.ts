import { EMAIL_RE, isValidTimeZone, slugProblem } from './validation';
import { readLogoUpload, type LogoUpload } from './logos';

/**
 * Parsing and validation shared by the create and edit restaurant forms, so
 * the two can't drift apart on what counts as a valid restaurant.
 */

export interface RestaurantFormValues {
  name: string;
  slug: string;
  codePrefix: string;
  offerDescription: string;
  offerExpiryDays: string;
  avgCheck: string;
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
    codePrefix: string;
    offerDescription: string;
    offerExpiryDays: number;
    avgCheckCents: number;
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
    /**
     * Set once offers exist: their codes already carry the prefix, so the form
     * disables that input — and a disabled input submits nothing, which is why
     * the stored value has to be supplied here rather than read back.
     */
    lockedCodePrefix?: string;
  }
): ParsedRestaurantForm {
  // Empty when the input was disabled, since a disabled input submits nothing.
  const submittedCodePrefix = str(formData, 'codePrefix').toUpperCase();

  const values: RestaurantFormValues = {
    name: str(formData, 'name'),
    slug: options.includeSlug ? str(formData, 'slug').toLowerCase() : (options.existingSlug ?? ''),
    codePrefix: options.lockedCodePrefix ?? submittedCodePrefix,
    offerDescription: str(formData, 'offerDescription'),
    offerExpiryDays: str(formData, 'offerExpiryDays'),
    avgCheck: str(formData, 'avgCheck'),
    timezone: str(formData, 'timezone'),
    contactEmail: str(formData, 'contactEmail').toLowerCase(),
    googleReviewUrl: str(formData, 'googleReviewUrl'),
    googlePlaceId: str(formData, 'googlePlaceId'),
    // Free text: the Places picker fills it, but an admin may need a suite
    // number or a mailing address the listing doesn't carry.
    address: str(formData, 'address')
  };

  const logo = readLogoUpload(formData.get('logo'));

  const expiryDays = Number(values.offerExpiryDays);
  // Number('') is 0 and Number('abc') is NaN — both must fail rather than
  // quietly becoming a real expiry.
  const expiryValid =
    values.offerExpiryDays !== '' &&
    Number.isInteger(expiryDays) &&
    expiryDays >= 1 &&
    expiryDays <= 365;

  const avgCheck = values.avgCheck === '' ? 0 : Number(values.avgCheck);
  const avgCheckValid = Number.isFinite(avgCheck) && avgCheck >= 0 && avgCheck < 100_000;

  let message: string | null = null;
  if (!values.name) message = 'Please enter the restaurant name.';
  else if (options.includeSlug && slugProblem(values.slug)) message = slugProblem(values.slug);
  else if (
    options.lockedCodePrefix &&
    submittedCodePrefix &&
    submittedCodePrefix !== options.lockedCodePrefix
  ) {
    // The form rendered the prefix as editable, but an offer has been issued
    // since — so it is locked now and this edit can't be applied. Say so:
    // quietly keeping the stored value would report "Changes saved" over a
    // change that didn't happen.
    message =
      'This restaurant has issued its first offer since you opened this page, so the code prefix is now fixed. Reload to see the current settings.';
  } else if (!/^[A-Z]{2,5}$/.test(values.codePrefix)) {
    message = 'Offer code prefix must be 2–5 letters.';
  } else if (!values.offerDescription) message = 'Please describe the welcome offer.';
  else if (!expiryValid) message = 'Offer expiry must be between 1 and 365 days.';
  else if (!avgCheckValid) message = 'Please enter a valid average check amount.';
  else if (!isValidTimeZone(values.timezone)) message = 'Please choose a valid timezone.';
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
      codePrefix: values.codePrefix,
      offerDescription: values.offerDescription,
      offerExpiryDays: expiryValid ? expiryDays : 30,
      avgCheckCents: avgCheckValid ? Math.round(avgCheck * 100) : 0,
      timezone: values.timezone,
      contactEmail: values.contactEmail || null,
      googleReviewUrl: values.googleReviewUrl || null,
      googlePlaceId: values.googlePlaceId || null,
      address: values.address || null
    }
  };
}
