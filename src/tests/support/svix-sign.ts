import { createHmac } from 'node:crypto';

/**
 * Mints the signature Resend's webhook would send.
 *
 * Deliberately re-implements the signing side with node:crypto rather than
 * reusing anything from `svix.ts`: a verifier tested against its own signer
 * agrees with itself no matter how wrong both are. This computes what the Svix
 * spec says — HMAC-SHA256 over `id.timestamp.body`, keyed with the
 * base64-decoded secret — so the tests prove interoperability, not symmetry.
 */
export interface SignedSvix {
  id: string;
  timestamp: string;
  signature: string;
}

export function signSvix(args: {
  secret: string;
  body: string;
  id?: string;
  /** Seconds since the epoch. Defaults to now; pass an old one to test skew. */
  timestamp?: number;
}): SignedSvix {
  const id = args.id ?? 'msg_test_00000000000000000000000000';
  const timestamp = String(args.timestamp ?? Math.floor(Date.now() / 1000));
  const raw = args.secret.startsWith('whsec_') ? args.secret.slice('whsec_'.length) : args.secret;

  const signature = createHmac('sha256', Buffer.from(raw, 'base64'))
    .update(`${id}.${timestamp}.${args.body}`)
    .digest('base64');

  return { id, timestamp, signature: `v1,${signature}` };
}

/** The same thing as the three HTTP headers a request carries. */
export function svixHeaderRecord(signed: SignedSvix): Record<string, string> {
  return {
    'svix-id': signed.id,
    'svix-timestamp': signed.timestamp,
    'svix-signature': signed.signature
  };
}

/** A Request shaped the way the webhook route expects one. */
export function signedRequest(args: {
  secret: string;
  body: string;
  id?: string;
  timestamp?: number;
  /** Merged over the computed headers, for the tampering cases. */
  headers?: Record<string, string>;
}): Request {
  return new Request('https://test.local/api/resend', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...svixHeaderRecord(signSvix(args)),
      ...args.headers
    },
    body: args.body
  });
}
