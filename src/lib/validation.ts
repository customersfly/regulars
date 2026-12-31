import { toE164 } from '#lib/phone.js';
import { hasOrderingWay, REDEMPTION_MODES, type Redemption } from '#lib/redemption.js';
import { SLUG_MAX_LENGTH } from '#lib/slugify.js';
import { legible } from '#lib/sms.js';

/**
 * The operator forms' field rules and their messages, shared by the server (which decides) and
 * the browser (which checks a step before Continue), so the two cannot drift. Each check
 * answers a message or null.
 */

/**
 * Deliberately permissive: anything stricter refuses addresses that deliver. Control characters
 * are out, since Postgres throws on a NUL.
 */
export const EMAIL_RE = /^[^\s@\p{Cc}]+@[^\s@\p{Cc}]+\.[^\s@\p{Cc}]+$/u;

/** What a logo may be. The server knows each by its first bytes, not by the type claimed. */
export const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const LOGO_ACCEPT = LOGO_TYPES.join(',');
export const LOGO_MAX_BYTES = 2 * 1024 * 1024;

/** Characters a message on the public contact form may hold. */
export const CONTACT_MESSAGE_MAX = 5000;

/** Lowercase words joined by single hyphens: "the-oak-room". */
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Uppercase because codes are uppercased first; short because the code spends SMS characters. */
const PROMO_CODE_RE = /^[A-Z0-9-]{2,16}$/;

/**
 * First path segments a restaurant can never have: a static route outranks `[slug]`, and a
 * printed QR code would point at the wrong page forever. Retired routes stay reserved.
 */
const RESERVED_SLUGS = new Set([
  'account',
  'admin',
  'api',
  'auth',
  'contact',
  'dashboard',
  'demo',
  'go',
  'login',
  'logos',
  'offer',
  'pitch',
  'privacy',
  'r',
  'redeem',
  'resubscribe',
  'review',
  'terms',
  'unsubscribe',
]);

/** An absolute http(s) URL, the only kind a guest's link may redirect to. */
export function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

const ZONE_RE =
  /^(?:Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific)(?:\/[A-Za-z_-]+)+$/;

/**
 * A named zone that Intl and Postgres read alike. Not looked up in `Intl.supportedValuesOf`:
 * runtimes list a renamed zone under different names (Asia/Calcutta, Asia/Kolkata) but accept
 * both. Offsets and abbreviations are out: Postgres reads "+05:00" as five hours behind UTC.
 */
export function isValidTimeZone(zone: string): boolean {
  if (zone === 'UTC') return true;
  if (!ZONE_RE.test(zone)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

function slugShape(value: string): string | null {
  if (value.length < 2 || value.length > SLUG_MAX_LENGTH || !SLUG_RE.test(value)) {
    return `Use 2 to ${SLUG_MAX_LENGTH} lowercase letters, numbers and single hyphens.`;
  }
  return null;
}

/** Why a signup URL name cannot be used, or null. Taken names are the database's to refuse. */
export function slugProblem(slug: string): string | null {
  if (!slug) return 'Enter a signup URL.';
  return (
    slugShape(slug) ?? (RESERVED_SLUGS.has(slug) ? 'That URL name is reserved by the app.' : null)
  );
}

/** A partner code's key: the slug's shape, but no reserved list, since it is a query value. */
export function partnerKeyProblem(key: string): string | null {
  return key ? slugShape(key) : 'Enter a code name.';
}

/** A promo code as stored: trimmed and uppercased, null for none. */
export const promoCode = (raw: string): string | null => raw.trim().toUpperCase() || null;

export function promoCodeProblem(raw: string): string | null {
  const code = promoCode(raw);
  return code && !PROMO_CODE_RE.test(code)
    ? 'Use 2 to 16 letters, numbers or dashes, or leave it empty.'
    : null;
}

/** Every field of the restaurant forms, as typed. The settings form carries a subset. */
export interface RestaurantInput {
  name: string;
  slug: string;
  timezone: string;
  address: string;
  googlePlaceId: string;
  googleReviewUrl: string;
  redemption: string;
  orderingUrl: string;
  orderingPhone: string;
  offerDescription: string;
  welcomePromoCode: string;
  contactEmail: string;
}

export type RestaurantField = keyof RestaurantInput | 'logo';

/**
 * What is wrong with the fields given, in form order, as `[field, message]`. A field left out
 * of `input` is not checked, so the settings form passes only what it edits.
 */
export function restaurantProblems(input: Partial<RestaurantInput>): [RestaurantField, string][] {
  const out: [RestaurantField, string][] = [];
  const check = (field: keyof RestaurantInput, problem: (value: string) => string | null) => {
    const value = input[field];
    if (value === undefined) return;
    const message = problem(value.trim());
    if (message) out.push([field, message]);
  };

  check('name', (v) => {
    if (!v) return 'Enter the restaurant’s name.';
    // One number texts for every restaurant, so the name is all that says who is writing.
    return legible(v)
      ? null
      : 'Add the name in Latin letters too. Texts can only carry those, and the name tells guests who is writing.';
  });
  check('slug', (v) => slugProblem(v.toLowerCase()));
  check('timezone', (v) =>
    isValidTimeZone(v) ? null : 'Enter a timezone from the list, such as America/New_York.',
  );
  check('googleReviewUrl', (v) =>
    v && !isHttpUrl(v) ? 'Enter the full review link, with https:// at the start.' : null,
  );
  check('redemption', (v) =>
    (REDEMPTION_MODES as readonly string[]).includes(v)
      ? null
      : 'Choose how guests use their offer.',
  );
  check('orderingUrl', (v) => {
    if (v && !isHttpUrl(v)) return 'Enter the full address, with https:// at the start.';
    const mode = input.redemption as Redemption;
    const phone = input.orderingPhone?.trim() ?? '';
    // An online door needs the site or the phone behind it; in store needs neither.
    return (REDEMPTION_MODES as readonly string[]).includes(mode) &&
      !hasOrderingWay({ redemption: mode, orderingUrl: v || null, orderingPhone: phone || null })
      ? 'Enter the ordering site’s address, or a phone for orders.'
      : null;
  });
  check('orderingPhone', (v) =>
    v && !toE164(v) ? 'Enter a phone number with its area code, or leave it empty.' : null,
  );
  check('offerDescription', (v) => (v ? null : 'Describe the welcome offer.'));
  check('welcomePromoCode', promoCodeProblem);
  check('contactEmail', (v) =>
    v && !EMAIL_RE.test(v) ? 'Enter an email address, such as hello@restaurant.com.' : null,
  );
  return out;
}
