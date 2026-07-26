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

/** Turns a restaurant name into a slug candidate: "Café Böhme" -> "cafe-bohme". */
export function slugify(name: string): string {
  return (
    name
      // NFKD splits "é" into "e" plus a combining accent, and stripping the
      // accents then leaves the base letters — otherwise the whole character
      // would be lost to the non-alphanumeric replace below.
      .normalize('NFKD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, SLUG_MAX_LENGTH)
      .replace(/-+$/, '')
  );
}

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
 * time.ts still falls back safely at render time either way.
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
