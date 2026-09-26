import { error, json } from '@sveltejs/kit';
import { and, eq, isNull } from 'drizzle-orm';
import { env } from '$env/dynamic/private';
import { db } from '$lib/server/db';
import { message } from '$lib/server/db/schema';
import { svixHeaders, verifySvixSignature } from '$lib/server/svix';
import { UNSUBSCRIBE_PATH } from '$lib/guest-links';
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
  // As text, not JSON: the signature covers the exact bytes.
  const body = await request.text();

  const verified = await verifySvixSignature({
    secret: env.RESEND_WEBHOOK_SECRET,
    headers: svixHeaders(request),
    body
  });
  if (!verified) {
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
  if (!providerId) return json({ ok: true });

  const [row] = await db
    .select({ id: message.id })
    .from(message)
    .where(eq(message.providerId, providerId))
    .limit(1);
  if (!row) return json({ ok: true });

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

    case 'email.bounced':
    case 'email.complained':
    case 'email.failed': {
      const bounce = event.data?.bounce;
      const detail = [bounce?.type, bounce?.subType].filter(Boolean).join('/');
      // Overwrites a 'sent' status on purpose; sentAt and deliveredAt stay.
      await db
        .update(message)
        .set({
          status: 'failed',
          error: `${event.type}${detail ? `: ${detail}` : ''}`.slice(0, 200)
        })
        .where(eq(message.id, row.id));
      break;
    }

    // email.sent, email.opened, email.delivery_delayed and anything later:
    // acknowledged, deliberately unrecorded.
    default:
      break;
  }

  return json({ ok: true });
};
