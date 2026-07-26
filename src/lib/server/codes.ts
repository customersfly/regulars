// 32 characters: A–Z and 2–9 minus the ambiguous 0/O and 1/I.
// 32 divides 256 evenly, so byte % 32 has no modulo bias.
const CODE_CHARSET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const CODE_LENGTH = 6;

/**
 * Generates an offer code like "TRA-7X42P9". Codes are globally unique in the
 * DB (enforced by a unique constraint) — callers retry on unique violation.
 */
export function generateOfferCode(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  let code = '';
  for (const byte of bytes) code += CODE_CHARSET[byte % CODE_CHARSET.length];
  return `${prefix}-${code}`;
}

/**
 * Password for a restaurant's shared staff credential, e.g. "K4PM-7RTX-92WD".
 * Uses the same unambiguous charset as offer codes because it gets read off a
 * screen and typed into a phone, often by someone who didn't generate it.
 */
export function generateStaffPassword(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  let out = '';
  for (const [i, byte] of bytes.entries()) {
    if (i > 0 && i % 4 === 0) out += '-';
    out += CODE_CHARSET[byte % CODE_CHARSET.length];
  }
  return out;
}

/** Unguessable token for the hosted offer URL (24 random bytes, base64url). */
export function generateOfferToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}
