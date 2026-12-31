/**
 * What a production log may say about a failure. A database error's detail quotes the row it
 * refused, and a provider's message can quote the recipient, so nothing is logged whole.
 */

/** Text for a log: anything shaped like an address or a phone number struck out, and bounded. */
export function scrub(text: string): string {
  return text
    .replace(/[^\s<>"'(),;:]+@[^\s<>"'(),;:]+/g, '[address]')
    .replace(/\+?\d[\d\s().-]{6,}\d/g, '[number]')
    .slice(0, 200);
}

/**
 * The failure behind a wrapper, down to the first error with a code: Drizzle throws the SQL as
 * its message and keeps the database's own error as the `cause`.
 */
export function rootCause(e: unknown): unknown {
  const seen = new Set<unknown>();
  let found = e;
  while (found instanceof Error && !hasCode(found)) {
    seen.add(found);
    if (!(found.cause instanceof Error) || seen.has(found.cause)) break;
    found = found.cause;
  }
  return found;
}

function hasCode(e: object): boolean {
  const { code } = e as { code?: unknown };
  return typeof code === 'string' || typeof code === 'number';
}

/**
 * A caught error for a log: its code (and constraint) when it or its cause has one, which is how
 * the database and the providers name a failure; otherwise its class and its scrubbed message.
 */
export function errorCode(e: unknown): string {
  const root = rootCause(e);
  if (!root || typeof root !== 'object') return scrub(String(root));
  const { code, constraint, name, message } = root as Record<string, unknown>;
  if (hasCode(root)) {
    return typeof constraint === 'string' ? `${code} (${constraint})` : String(code);
  }
  const kind = typeof name === 'string' ? name : 'unknown';
  return typeof message === 'string' && message ? `${kind}: ${scrub(message)}` : kind;
}
