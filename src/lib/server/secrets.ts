/**
 * Compares a caller-supplied credential against the configured one with no
 * early exit on content (`===` short-circuits at the first differing byte).
 * Not rigorously constant-time; the length check is a harmless early exit.
 */
export function secretMatches(provided: string | undefined, expected: string | undefined): boolean {
  // An unset expectation must never match, or a misconfigured deploy accepts every caller.
  if (!expected || !provided) return false;
  if (provided.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < provided.length; i++) {
    diff |= provided.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

/** Reads a `Bearer <token>` Authorization header, or undefined if absent. */
export function bearerToken(request: Request): string | undefined {
  const header = request.headers.get('authorization');
  if (!header) return undefined;
  const [scheme, ...rest] = header.split(' ');
  if (scheme.toLowerCase() !== 'bearer') return undefined;
  const token = rest.join(' ').trim();
  return token || undefined;
}
