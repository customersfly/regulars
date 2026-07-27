import { error, json } from '@sveltejs/kit';
import { and, eq, isNull } from 'drizzle-orm';
import { env } from '$env/dynamic/private';
import { db } from '$lib/server/db';
import { message } from '$lib/server/db/schema';
import { svixHeaders, verifySvixSignature } from '$lib/server/svix';
import type { RequestHandler } from './$types';

/**
 * Resend delivery events, folded back onto the ledger row that sent them.
 *
 * Unlike Twilio's callbacks (decisions.md, "No Twilio webhooks"), this needs no CSRF workaround:
 * SvelteKit's pre-routing check only guards form content types and Resend posts
 * JSON. The other side of that coin is that nothing guards it either — hence
 * the signature check, which is the only thing standing between this endpoint
 * and the open internet (decisions.md, "The Resend webhook verifies a signature").
 */

/** What we read out of a payload. Everything else in it is ignored. */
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

/** Resend's timestamp when it looks usable, otherwise now. */
function eventTime(...candidates: (string | undefined)[]): Date {
  for (const value of candidates) {
    if (!value) continue;
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

export const POST: RequestHandler = async ({ request }) => {
  // Read the body as text, not JSON: the signature covers the exact bytes, and
  // parsing then re-serialising would change them.
  const body = await request.text();

  const verified = await verifySvixSignature({
    secret: env.RESEND_WEBHOOK_SECRET,
    headers: svixHeaders(request),
    body
  });
  if (!verified) {
    // Deliberately unspecific, and deliberately not logged: an endpoint on the
    // open internet gets background noise, and neither the caller nor our logs
    // benefit from a running commentary on it.
    error(401, 'Not authorized.');
  }

  let event: ResendEvent;
  try {
    event = JSON.parse(body) as ResendEvent;
  } catch {
    error(400, 'Malformed payload.');
  }

  const providerId = event.data?.email_id;
  // Nothing to correlate. Operational mail (invites, sign-in codes, lead
  // alerts) is deliberately outside the ledger, so this is the ordinary case
  // rather than a problem — and it must answer 200, or Svix retries for hours.
  if (!providerId) return json({ ok: true });

  const [row] = await db
    .select({ id: message.id })
    .from(message)
    .where(eq(message.providerId, providerId))
    .limit(1);
  if (!row) return json({ ok: true });

  switch (event.type) {
    case 'email.delivered':
      // First delivery wins; a duplicate webhook must not move the timestamp.
      // Deliberately leaves `status` alone — it records what *we* did.
      await db
        .update(message)
        .set({ deliveredAt: eventTime(event.data?.created_at, event.created_at) })
        .where(and(eq(message.id, row.id), isNull(message.deliveredAt)));
      break;

    case 'email.clicked': {
      const link = event.data?.click?.link ?? '';
      // Every automated email carries an unsubscribe link, and counting a click
      // on it as engagement would make the review-request numbers a lie.
      if (link.includes('/unsubscribe')) break;
      await db
        .update(message)
        .set({ clickedAt: eventTime(event.data?.click?.timestamp, event.created_at) })
        .where(and(eq(message.id, row.id), isNull(message.clickedAt)));
      break;
    }

    case 'email.bounced':
    case 'email.complained':
    case 'email.failed': {
      const bounce = event.data?.bounce;
      const detail = [bounce?.type, bounce?.subType].filter(Boolean).join('/');
      // Overwrites a 'sent' status on purpose: Resend accepting a message and
      // the mailbox accepting it are different facts, and this is the later,
      // truer one. sentAt and deliveredAt are left as they were — both did
      // happen, and erasing them would lose the sequence of events.
      await db
        .update(message)
        .set({
          status: 'failed',
          error: `${event.type}${detail ? `: ${detail}` : ''}`.slice(0, 200)
        })
        .where(eq(message.id, row.id));
      break;
    }

    // email.sent, email.opened, email.delivery_delayed and anything Resend adds
    // later: acknowledged, deliberately unrecorded. There is no openedAt column
    // and open tracking is a different decision from delivery tracking.
    default:
      break;
  }

  return json({ ok: true });
};
