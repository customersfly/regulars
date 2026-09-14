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
 * An offer template's own link, from a form. Empty is the ordinary case and
 * means "the restaurant's ordering page"; anything else has to be somewhere
 * /go can redirect to, by the same rule `restaurant.orderingUrl` follows.
 */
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

/**
 * An absolute http(s) URL — the only thing /go can redirect a guest to.
 *
 * One predicate for both writers of `restaurant.orderingUrl` (the admin
 * restaurant form and the owner's settings page), so the rule cannot be
 * tightened in one and forgotten in the other.
 */
export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Route segments that can never be restaurant slugs. A static first segment
 * outranks `[slug]` in SvelteKit's routing, so a restaurant slugged after a
 * top-level route would have its `/<slug>/vip` page shadowed — with a printed
 * QR code pointing at the wrong handler forever. Keep in step with the top
 * level of src/routes, including non-page routes like /logos; a guard in
 * `src/tests/meta.spec.ts` fails the suite when a new route is missing here.
 * Retired routes (offer, redeem, account) stay reserved: their links are in
 * old messages, and a restaurant squatting one would catch that traffic.
 */
export const RESERVED_SLUGS = [
  'contact',
  'demo',
  'go',
  'offer',
  'redeem',
  'review',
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
 * Why a partner code's key is unusable, or null when it is fine.
 *
 * The slug's shape and length rules, because a key is the same kind of thing: a
 * short printed token an admin reads aloud to a printer. **Not** the reserved
 * list: a key is a query value (`/{slug}/vip?via={key}`), never a route segment,
 * so a partner called `admin` shadows nothing.
 */
export function partnerKeyProblem(key: string): string | null {
  if (key.length < SLUG_MIN_LENGTH) return 'The code name is too short.';
  if (key.length > SLUG_MAX_LENGTH) return 'The code name is too long.';
  if (!SLUG_RE.test(key)) return 'Use lowercase letters, numbers and single hyphens only.';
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
