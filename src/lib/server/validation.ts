import { SLUG_MAX_LENGTH } from '#lib/slugify.js';
import {
  EMAIL_RE,
  PROMO_CODE_RE,
  SIGNUP_MESSAGES,
  SLUG_MIN_LENGTH,
  SLUG_RE,
  isHttpUrl
} from '#lib/input-shapes.js';
import { toE164 } from '#lib/phone.js';
import * as v from 'valibot';

export { EMAIL_RE, isHttpUrl };

// Shared input validation, applied from several routes.

/** A form field's text, trimmed; empty when it is missing or a file. */
export function formText(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value.trim() : '';
}

/** A remote form's text field, trimmed; a control the form did not carry is present and empty. */
export const trimmed = v.pipe(v.string(), v.trim());

/** `trimmed`, with a missing field reading as '' (as `formText` reads one). */
export const text = v.optional(trimmed, '');

/**
 * A switch's wanted state, posted as 'true' or 'false'. A stale page then asks
 * for what it showed its user, where a bare "flip it" would do the opposite.
 */
export const wanted = v.pipe(
  v.picklist(['true', 'false']),
  v.transform((state) => state === 'true')
);

/** An offer template's own link, from a form. Empty means "the restaurant's ordering page". */
export function parseOfferLink(raw: string): { url: string | null; message: string | null } {
  const url = raw.trim();
  if (!url) return { url: null, message: null };
  if (!isHttpUrl(url)) {
    return { url: null, message: 'The offer link must be a full http(s) address.' };
  }
  return { url, message: null };
}

/**
 * The restaurant's phone for orders, from a form. Empty means no call door
 * (`{ phone: null }`); a number that will not dial is refused rather than stored.
 */
export function parseOrderingPhone(raw: string): { phone: string | null; message: string | null } {
  const typed = raw.trim();
  if (!typed) return { phone: null, message: null };
  const phone = toE164(typed);
  if (!phone) return { phone: null, message: SIGNUP_MESSAGES.phoneInvalid };
  return { phone, message: null };
}

/**
 * Normalizes and validates a promo code as typed. Empty means "no code"
 * (`{ code: null }`); anything invalid returns a message for the form.
 */
export function parsePromoCode(raw: string): { code: string | null; message: string | null } {
  const code = raw.trim().toUpperCase();
  if (!code) return { code: null, message: null };
  if (!PROMO_CODE_RE.test(code)) {
    return {
      code: null,
      message: 'Promo codes are 2–16 letters, numbers or dashes.'
    };
  }
  return { code, message: null };
}

/**
 * Route segments that can never be restaurant slugs: a static first segment
 * outranks `[slug]`, and a printed QR code would point at the wrong handler
 * forever. Keep in step with the top level of src/routes (`meta.spec.ts`
 * checks). Retired routes stay reserved, since their links are in old messages.
 */
const RESERVED_SLUGS = new Set([
  'contact',
  'demo',
  'go',
  'offer',
  'redeem',
  'review',
  'r',
  'resubscribe',
  'login',
  'account',
  'admin',
  'dashboard',
  'api',
  'auth',
  'pitch',
  'privacy',
  'restaurants',
  'terms',
  'unsubscribe',
  'logos'
]);

export function isReservedSlug(slug: string): boolean {
  return RESERVED_SLUGS.has(slug.toLowerCase());
}

/** Why a slug-shaped value is unusable, named as its form names it, or null when it is fine. */
function slugShapeProblem(value: string, noun: 'URL name' | 'code name'): string | null {
  if (value.length < SLUG_MIN_LENGTH) return `The ${noun} is too short.`;
  if (value.length > SLUG_MAX_LENGTH) return `The ${noun} is too long.`;
  if (!SLUG_RE.test(value)) return 'Use lowercase letters, numbers and single hyphens only.';
  return null;
}

/** Human-readable reason the slug is unusable, or null when it's fine. */
export function slugProblem(slug: string): string | null {
  const shape = slugShapeProblem(slug, 'URL name');
  if (shape) return shape;
  return isReservedSlug(slug) ? 'That URL name is reserved by the app.' : null;
}

/**
 * Why a partner code's key is unusable, or null when it is fine. The slug's
 * shape rules, but not the reserved list: a key is a query value, never a route segment.
 */
export function partnerKeyProblem(key: string): string | null {
  return slugShapeProblem(key, 'code name');
}

/**
 * Strict IANA check against the canonical list, so an admin can't save a zone
 * that later renders as UTC. Aliases like "US/Eastern" are rejected on purpose.
 */
export function isValidTimeZone(timeZone: string): boolean {
  return Intl.supportedValuesOf('timeZone').includes(timeZone);
}
