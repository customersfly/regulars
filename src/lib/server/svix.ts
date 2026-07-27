import { secretMatches } from './secrets';

/**
 * Svix webhook signature verification, which is what Resend signs with.
 *
 * Hand-written rather than pulling in the `svix` package: it is one HMAC and a
 * timestamp check, WebCrypto is available on Workers, and the repo has kept its
 * runtime dependencies to two.
 *
 * This exists because a webhook is a request *we do not make* — Resend calls
 * us, so there is no header of ours to authenticate with, and the only thing we
 * control is what we can recognise after the fact. See decisions.md, "The Resend webhook verifies a signature".
 */

/**
 * How far out of step the sender's clock may be. Svix's own libraries use five
 * minutes. Narrow enough that a captured request stops being replayable almost
 * immediately, wide enough to survive ordinary clock drift.
 */
const TOLERANCE_SECONDS = 300;

export interface SvixHeaders {
  id: string | null;
  timestamp: string | null;
  signature: string | null;
}

/** The three headers Svix signs with, as sent by Resend. */
export function svixHeaders(request: Request): SvixHeaders {
  return {
    id: request.headers.get('svix-id'),
    timestamp: request.headers.get('svix-timestamp'),
    signature: request.headers.get('svix-signature')
  };
}

// Returns the ArrayBuffer rather than a view: WebCrypto's BufferSource wants a
// plain ArrayBuffer backing, and a bare Uint8Array is typed loosely enough
// (ArrayBufferLike, which admits SharedArrayBuffer) that it doesn't satisfy it.
function base64ToBuffer(value: string): ArrayBuffer {
  const binary = atob(value);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return buffer;
}

function bytesToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/**
 * Whether this request really came from Resend.
 *
 * `body` must be the **raw** text exactly as received — the signature covers
 * the bytes, so anything that re-serialises the payload (parsing it to JSON and
 * back) changes them and the check will fail for the wrong reason.
 *
 * Never throws: malformed input from an unauthenticated caller is a `false`,
 * not a 500.
 */
export async function verifySvixSignature(args: {
  secret: string | undefined;
  headers: SvixHeaders;
  body: string;
  now?: Date;
}): Promise<boolean> {
  const { secret, headers, body } = args;
  if (!secret || !headers.id || !headers.timestamp || !headers.signature) return false;

  // Replay protection. Without this the signature stays valid forever, so a
  // captured request could be posted back at any point.
  const sent = Number(headers.timestamp);
  if (!Number.isFinite(sent)) return false;
  const nowSeconds = Math.floor((args.now ?? new Date()).getTime() / 1000);
  if (Math.abs(nowSeconds - sent) > TOLERANCE_SECONDS) return false;

  try {
    // The signing secret is `whsec_` followed by the base64 key; only the key
    // is the HMAC material.
    const raw = secret.startsWith('whsec_') ? secret.slice('whsec_'.length) : secret;
    const key = await crypto.subtle.importKey(
      'raw',
      base64ToBuffer(raw),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const signed = `${headers.id}.${headers.timestamp}.${body}`;
    const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signed).buffer);
    const expected = bytesToBase64(mac);

    // The header carries a space-delimited list, each entry `v1,<signature>`.
    // More than one appears while a signing secret is being rotated, and any
    // of them matching is a valid request.
    return headers.signature
      .split(' ')
      .filter((part) => part.startsWith('v1,'))
      .some((part) => secretMatches(part.slice('v1,'.length), expected));
  } catch {
    // A secret that isn't valid base64, or anything else malformed.
    return false;
  }
}
