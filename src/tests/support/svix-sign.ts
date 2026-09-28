import { createHmac } from 'node:crypto';

/**
 * Mints the signature Resend's webhook would send, with node:crypto rather
 * than the route's own WebCrypto code: a verifier tested against its own
 * signer agrees with itself no matter how wrong both are.
 */
export function signSvix(args: {
  secret: string;
  body: string;
  id?: string;
  /** Seconds since the epoch. Defaults to now; pass an old one to test skew. */
  timestamp?: number;
}) {
  const id = args.id ?? 'msg_test_00000000000000000000000000';
  const timestamp = String(args.timestamp ?? Math.floor(Date.now() / 1000));
  const raw = args.secret.startsWith('whsec_') ? args.secret.slice('whsec_'.length) : args.secret;

  const signature = createHmac('sha256', Buffer.from(raw, 'base64'))
    .update(`${id}.${timestamp}.${args.body}`)
    .digest('base64');

  return { id, timestamp, signature: `v1,${signature}` };
}
