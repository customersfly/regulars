// Shared input validation, applied from several routes.

/** Deliberately permissive: anything stricter rejects addresses that deliver. */
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Lowercase words joined by single hyphens, e.g. "fioritaly", "the-oak-room". */
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const SLUG_MIN_LENGTH = 2;
export const SLUG_MAX_LENGTH = 40;

/**
 * Uppercase-only because `parsePromoCode` uppercases before testing. The cap
 * is tight on purpose: the code is spent out of the SMS septet budget.
 */
export const PROMO_CODE_RE = /^[A-Z0-9-]{2,16}$/;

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
export const RESERVED_SLUGS = [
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
] as const;

export function isReservedSlug(slug: string): boolean {
  return (RESERVED_SLUGS as readonly string[]).includes(slug.toLowerCase());
}

// Slug suggestion is client-side only (restaurant-fields.svelte); the server only validates.

/** Human-readable reason the slug is unusable, or null when it's fine. */
export function slugProblem(slug: string): string | null {
  if (slug.length < SLUG_MIN_LENGTH) return 'The URL name is too short.';
  if (slug.length > SLUG_MAX_LENGTH) return 'The URL name is too long.';
  if (!SLUG_RE.test(slug)) {
    return 'Use lowercase letters, numbers and single hyphens only.';
  }
  if (isReservedSlug(slug)) return 'That URL name is reserved by the app.';
  return null;
}

/**
 * Why a partner code's key is unusable, or null when it is fine. The slug's
 * shape rules, but not the reserved list: a key is a query value, never a route segment.
 */
export function partnerKeyProblem(key: string): string | null {
  if (key.length < SLUG_MIN_LENGTH) return 'The code name is too short.';
  if (key.length > SLUG_MAX_LENGTH) return 'The code name is too long.';
  if (!SLUG_RE.test(key)) return 'Use lowercase letters, numbers and single hyphens only.';
  return null;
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
  for (const c of [e, (e as { cause?: unknown })?.cause]) {
    const err = c as { code?: string; constraint?: string } | undefined;
    if (err?.code === '23505') return err.constraint ?? '';
    if (/duplicate key/i.test(String(c))) {
      return String(c).match(/unique constraint "([^"]+)"/i)?.[1] ?? '';
    }
  }
  return null;
}
