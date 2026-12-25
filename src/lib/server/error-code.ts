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
 * A caught error for a log: its code (and constraint) when it has one, which is how the
 * database and the providers name a failure; otherwise its class and its scrubbed message.
 */
export function errorCode(e: unknown): string {
  if (!e || typeof e !== 'object') return scrub(String(e));
  const { code, constraint, name, message } = e as Record<string, unknown>;
  if (typeof code === 'string' || typeof code === 'number') {
    return typeof constraint === 'string' ? `${code} (${constraint})` : String(code);
  }
  const kind = typeof name === 'string' ? name : 'unknown';
  return typeof message === 'string' && message ? `${kind}: ${scrub(message)}` : kind;
}
