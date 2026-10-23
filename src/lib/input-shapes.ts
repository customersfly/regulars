/**
 * The shapes a form field must have, shared by the server's checks
 * (`#lib/server/validation`) and the pages that check before sending, so the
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
 * The guest signup's refusals, in the words the server sends and the page
 * shows before sending. `phoneInvalid` is also the ordering phone's.
 */
export const SIGNUP_MESSAGES = {
  name: 'Please enter your name.',
  email: 'Please enter a valid email address.',
  phone: 'Please enter your phone number.',
  phoneInvalid:
    'Please enter a valid phone number. Include the country code if you’re outside the US.',
  birthday: 'Please pick a valid birthday month and day, or leave both empty.',
  consent: 'Please tick the box so we can send you your gift.'
} as const;
