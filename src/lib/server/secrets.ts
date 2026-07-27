/**
 * Comparing a caller-supplied credential against the configured one.
 *
 * Naive `===` on strings short-circuits at the first differing byte, which in
 * principle leaks the shared prefix through timing. In practice a 32-byte
 * random token behind network jitter is not realistically attackable that way,
 * so this is cheap insurance rather than a load-bearing defence — but it costs
 * one loop, and getting it wrong later is harder than getting it right now.
 *
 * Not rigorously constant-time: JavaScript strings can't be, and the length
 * check below is itself a (harmless) early exit. What it guarantees is no early
 * exit on *content*.
 */
export function secretMatches(provided: string | undefined, expected: string | undefined): boolean {
  // An unset expectation must never match, or a misconfigured deploy would
  // accept every caller.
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
