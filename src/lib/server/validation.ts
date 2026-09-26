import { SLUG_MAX_LENGTH } from '$lib/slugify';

// Shared input validation, applied from several routes.

/** A form field's text, trimmed; empty when it is missing or a file. */
export function formText(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value.trim() : '';
}

/** Deliberately permissive: anything stricter rejects addresses that deliver. */
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Lowercase words joined by single hyphens, e.g. "fioritaly", "the-oak-room". */
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const SLUG_MIN_LENGTH = 2;

/**
 * Uppercase-only because `parsePromoCode` uppercases before testing. The cap
 * is tight on purpose: the code is spent out of the SMS septet budget.
 */
const PROMO_CODE_RE = /^[A-Z0-9-]{2,16}$/;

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

/** An absolute http(s) URL, the only thing /go can redirect a guest to. */
export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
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

/**
 * The violated unique-constraint name for a Postgres 23505 error ('' when the
 * driver didn't say which), or null when the error isn't a unique violation.
 */
export function uniqueViolationConstraint(e: unknown): string | null {
  for (const c of withCause(e)) {
    const err = c as { code?: string; constraint?: string } | undefined;
    if (err?.code === '23505') return err.constraint ?? '';
    if (/duplicate key/i.test(String(c))) {
      return String(c).match(/unique constraint "([^"]+)"/i)?.[1] ?? '';
    }
  }
  return null;
}

/**
 * Whether an error is a delete or update refused by a foreign key: 23503, or
 * 23001 when the key is `ON DELETE RESTRICT`.
 */
export function isForeignKeyViolation(e: unknown): boolean {
  return withCause(e).some((c) => {
    const code = (c as { code?: string } | undefined)?.code;
    return code === '23503' || code === '23001' || /foreign key constraint/i.test(String(c));
  });
}

/** The error and the driver error Drizzle may have wrapped it around. */
const withCause = (e: unknown): unknown[] => [e, (e as { cause?: unknown })?.cause];
