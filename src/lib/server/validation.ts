// Shared input validation. These live together because the same rules are
// applied from several routes — a second copy of any of them is a bug waiting
// for one copy to be tightened and the others forgotten.

/**
 * Deliberately permissive: something@something.tld. Anything stricter starts
 * rejecting addresses that genuinely deliver, and the real proof an address
 * works is a message arriving at it.
 */
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Lowercase words joined by single hyphens, e.g. "fioritaly", "the-oak-room". */
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * The largest check anyone is plausibly settling with a VIP offer attached.
 * High enough never to reject a real party, low enough that a typo'd extra
 * digit is caught rather than quietly booked as revenue.
 */
export const MAX_CHECK_DOLLARS = 100_000;

/**
 * Parses a check amount as typed into a form, in dollars, to integer cents.
 *
 * Two routes write `offer.check_amount_cents` — staff at redemption and an
 * admin correcting them afterwards — and they must agree on what a valid
 * amount is, or the same figure is accepted on one screen and refused on the
 * other. Returns null for anything unusable; the caller decides whether an
 * empty box means "invalid" or "clear it".
 */
export function parseCheckAmountCents(raw: string): number | null {
  const amount = Number.parseFloat(raw);
  if (!Number.isFinite(amount) || amount <= 0 || amount >= MAX_CHECK_DOLLARS) return null;
  return Math.round(amount * 100);
}

export const SLUG_MIN_LENGTH = 2;
export const SLUG_MAX_LENGTH = 40;

/**
 * A promo code as the restaurant's own ordering system takes it: letters,
 * digits and dashes, 2–16 characters. Uppercase-only because `promoCodeProblem`
 * uppercases before testing — codes are shown uppercase everywhere, and a
 * mixed-case copy of the same code should not read as a different one. The cap
 * is tight on purpose: the code is spent out of the SMS septet budget, and
 * every character here is one the owner's message loses.
 */
export const PROMO_CODE_RE = /^[A-Z0-9-]{2,16}$/;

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
 * Route segments that can never be restaurant slugs, because `/<slug>/vip`
 * would otherwise collide with a real top-level route. Keep in step with the
 * top level of src/routes — including non-page routes like /logos.
 */
export const RESERVED_SLUGS = [
  'demo',
  'offer',
  'redeem',
  'login',
  'account',
  'admin',
  'dashboard',
  'api',
  'auth',
  'pitch',
  'unsubscribe',
  'logos'
] as const;

export function isReservedSlug(slug: string): boolean {
  return (RESERVED_SLUGS as readonly string[]).includes(slug.toLowerCase());
}

// Note: slug *suggestion* (name -> "cafe-bohme") is client-side only, in
// restaurant-fields.svelte — the server never invents slugs, it only validates
// the one submitted.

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
 * Strict IANA check against the canonical list, so an admin can't save a
 * timezone that later silently renders as UTC. `Intl.supportedValuesOf` is
 * available on workerd and every evergreen browser. Aliases like "US/Eastern"
 * are rejected on purpose — the picker only offers canonical names, and
 * $lib/wall-clock still falls back safely at render time either way.
 */
export function isValidTimeZone(timeZone: string): boolean {
  return Intl.supportedValuesOf('timeZone').includes(timeZone);
}

/**
 * The violated unique-constraint name for a Postgres 23505 error ('' when the
 * driver didn't say which), or null when the error isn't a unique violation.
 * Lets a caller tell "this slug is taken" apart from a real failure.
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
