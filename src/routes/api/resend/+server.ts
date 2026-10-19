import { error } from '@sveltejs/kit';
import { and, eq, isNull } from 'drizzle-orm';
import { RESEND_WEBHOOK_SECRET } from '$app/env/private';
import { db } from '#lib/server/db/index.js';
import { customer, message } from '#lib/server/db/schema.js';
import { secretMatches } from '#lib/server/secrets.js';
import { UNSUBSCRIBE_PATH } from '#lib/guest-links.js';
import type { RequestHandler } from './$types';

// Resend delivery events, folded back onto the ledger row that sent them. Resend
// posts JSON, so SvelteKit's CSRF check does not apply; the signature check is
// the only guard. See docs/decisions.md, "The Resend webhook".

interface ResendEvent {
  type?: string;
  created_at?: string;
  data?: {
    email_id?: string;
    created_at?: string;
    click?: { link?: string; timestamp?: string };
    bounce?: { type?: string; subType?: string };
  };
}

/** How far out of step Svix's clock may be; its own libraries use five minutes. */
const TOLERANCE_SECONDS = 300;

// An ArrayBuffer rather than a view: a bare Uint8Array is typed as
// ArrayBufferLike, which does not satisfy WebCrypto's BufferSource.
function base64ToBuffer(value: string): ArrayBuffer {
  const binary = atob(value);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return buffer;
}

function bytesToBase64(buffer: ArrayBuffer): string {
  let binary = '';
  for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/**
 * Whether this request really came from Resend, which signs with Svix: one
 * HMAC and a timestamp, hand-written rather than the `svix` package. `body` is
 * the raw text as received, since the signature covers the bytes. Never
 * throws: malformed input from an unauthenticated caller is `false`, not a 500.
 */
async function signedByResend(request: Request, body: string): Promise<boolean> {
  const secret = RESEND_WEBHOOK_SECRET;
  const id = request.headers.get('svix-id');
  const timestamp = request.headers.get('svix-timestamp');
  const signatures = request.headers.get('svix-signature');
  if (!secret || !id || !timestamp || !signatures) return false;

  // Replay protection: without it the signature stays valid forever.
  const sent = Number(timestamp);
  if (!Number.isFinite(sent) || Math.abs(Date.now() / 1000 - sent) > TOLERANCE_SECONDS) {
    return false;
  }

  try {
    // The secret is `whsec_` followed by the base64 key; only the key is HMAC material.
    const raw = secret.startsWith('whsec_') ? secret.slice('whsec_'.length) : secret;

    const key = await crypto.subtle.importKey(
      'raw',
      base64ToBuffer(raw),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const signed = new TextEncoder().encode(`${id}.${timestamp}.${body}`).buffer;
    const expected = bytesToBase64(await crypto.subtle.sign('HMAC', key, signed));

    // A space-delimited list of `v1,<signature>`; more than one appears while a
    // secret is being rotated, and any match is valid.
    return signatures
      .split(' ')
      .filter((part) => part.startsWith('v1,'))
      .some((part) => secretMatches(part.slice('v1,'.length), expected));
  } catch {
    // A secret that isn't valid base64, or anything else malformed.
    return false;
  }
}

/** Resend's timestamp when it looks usable, otherwise now. */
function eventTime(...candidates: (string | undefined)[]): Date {
  for (const value of candidates) {
    if (!value) continue;
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

/** Turns the row into a failure, with the provider's reason. Overwrites `sent` on purpose; `sentAt` and `deliveredAt` stay. */
async function markFailed(id: string, event: ResendEvent): Promise<void> {
  const bounce = event.data?.bounce;
  const detail = [bounce?.type, bounce?.subType].filter(Boolean).join('/');
  await db
    .update(message)
    .set({ status: 'failed', error: `${event.type}${detail ? `: ${detail}` : ''}`.slice(0, 200) })
    .where(eq(message.id, id));
}

export const POST: RequestHandler = async ({ request }) => {
  // As text, not JSON: the signature covers the exact bytes.
  const body = await request.text();
  if (!(await signedByResend(request, body))) {
    // Deliberately unspecific and not logged: an open endpoint gets background noise.
    error(401, 'Not authorized.');
  }

  let event: ResendEvent;
  try {
    event = JSON.parse(body) as ResendEvent;
  } catch {
    error(400, 'Malformed payload.');
  }

  const providerId = event.data?.email_id;
  // Operational mail is outside the ledger, so this is ordinary; it must answer
  // 200 or Svix retries for hours.
  if (!providerId) return Response.json({ ok: true });

  const [row] = await db
    .select({ id: message.id, customerId: message.customerId })
    .from(message)
    .where(eq(message.providerId, providerId))
    .limit(1);
  if (!row) return Response.json({ ok: true });

  switch (event.type) {
    case 'email.delivered':
      // First delivery wins. `status` is left alone: it records what we did.
      await db
        .update(message)
        .set({ deliveredAt: eventTime(event.data?.created_at, event.created_at) })
        .where(and(eq(message.id, row.id), isNull(message.deliveredAt)));
      break;

    case 'email.clicked': {
      const link = event.data?.click?.link ?? '';
      // An unsubscribe click is not engagement.
      if (link.includes(UNSUBSCRIBE_PATH)) break;
      await db
        .update(message)
        .set({ clickedAt: eventTime(event.data?.click?.timestamp, event.created_at) })
        .where(and(eq(message.id, row.id), isNull(message.clickedAt)));
      break;
    }

    case 'email.complained':
      // Marked as spam: an unsubscribe in all but name, so no later send targets
      // them. A hard bounce is not consent, and is left to Resend's suppression.
      await db
        .update(customer)
        .set({ emailOptedOutAt: eventTime(event.created_at) })
        .where(and(eq(customer.id, row.customerId), isNull(customer.emailOptedOutAt)));
      await markFailed(row.id, event);
      break;

    case 'email.bounced':
    case 'email.failed':
      await markFailed(row.id, event);
      break;

    default:
      // email.sent, email.opened, email.delivery_delayed and anything later:
      // acknowledged, deliberately unrecorded.
      break;
  }

  return Response.json({ ok: true });
};
