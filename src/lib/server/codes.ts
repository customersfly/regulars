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

/** Unguessable token for the tracked /go/{token} link (24 random bytes, base64url). */
export function generateOfferToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}
