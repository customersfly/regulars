/**
 * The shapes a form field must have, shared by the server's checks
 * (`#lib/server/validation.js`) and the pages that check before sending, so the
 * two cannot drift. Framework-free and shared with the browser: never import
 * `#lib/server` (guarded in `src/tests/meta.spec.ts`).
 */

/** Deliberately permissive: anything stricter rejects addresses that deliver. */
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Lowercase words joined by single hyphens, e.g. "fioritaly", "the-oak-room". */
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const SLUG_MIN_LENGTH = 2;

/**
 * Uppercase-only because `parsePromoCode` uppercases before testing. The cap
 * is tight on purpose: the code is spent out of the SMS septet budget.
 */
export const PROMO_CODE_RE = /^[A-Z0-9-]{2,16}$/;
