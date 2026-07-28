import { createHmac } from 'node:crypto';

/**
 * Mints the headers Resend's webhook would send.
 *
 * Deliberately re-implements the signing side with node:crypto rather than
 * reusing anything from `svix.ts`: a verifier tested against its own signer
 * agrees with itself no matter how wrong both are. This computes what the
 * Svix spec says — HMAC-SHA256 over `id.timestamp.body`, keyed with the
 * base64-decoded secret — so the test proves interoperability, not symmetry.
 */
export function signSvix(args: {
  secret: string;
  body: string;
  id?: string;
  /** Seconds since the epoch. Defaults to now; pass an old one to test skew. */
  timestamp?: number;
}): Record<string, string> {
  const id = args.id ?? 'msg_test_00000000000000000000000000';
  const timestamp = args.timestamp ?? Math.floor(Date.now() / 1000);
  const raw = args.secret.startsWith('whsec_') ? args.secret.slice('whsec_'.length) : args.secret;

  const signature = createHmac('sha256', Buffer.from(raw, 'base64'))
    .update(`${id}.${timestamp}.${args.body}`)
    .digest('base64');

  return {
    'svix-id': id,
    'svix-timestamp': String(timestamp),
    'svix-signature': `v1,${signature}`
  };
}

/** A Request shaped the way the webhook route expects one. */
export function signedRequest(args: {
  secret: string;
  body: string;
  id?: string;
  timestamp?: number;
  /** Replaces the computed headers, for the tampering cases. */
  headers?: Record<string, string>;
}): Request {
  return new Request('https://test.local/api/resend', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...signSvix(args),
      ...args.headers
    },
    body: args.body
  });
}
