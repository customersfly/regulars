import { and, eq, isNull, lte } from 'drizzle-orm';
import { RESEND_API_KEY, RESEND_WEBHOOK_SECRET } from '$app/env/private';
import { Resend, type WebhookEventPayload } from 'resend';
import { db } from '#lib/server/db/index.js';
import { customer, message } from '#lib/server/db/schema.js';

/**
 * Resend's delivery events, folded back onto the `message` row that sent them. The signature
 * is the only guard (Resend posts JSON, so Kit's CSRF check does not apply). Answers with the
 * HTTP status to return: 401 for a bad or unconfigured signature, else 200, unknown ids
 * included, or Resend retries for hours.
 */
export async function receiveResendWebhook(payload: string, headers: Headers): Promise<number> {
  if (!RESEND_WEBHOOK_SECRET) return 401;
  let event: WebhookEventPayload;
  try {
    // `verify` needs no API key, but the constructor refuses to run without one.
    event = new Resend(RESEND_API_KEY || 're_verify_only').webhooks.verify({
      payload,
      headers: {
        id: headers.get('svix-id') ?? headers.get('webhook-id') ?? '',
        timestamp: headers.get('svix-timestamp') ?? headers.get('webhook-timestamp') ?? '',
        signature: headers.get('svix-signature') ?? headers.get('webhook-signature') ?? '',
      },
      webhookSecret: RESEND_WEBHOOK_SECRET,
    });
  } catch {
    return 401;
  }

  switch (event.type) {
    case 'email.bounced':
    case 'email.failed':
    case 'email.suppressed': {
      const row = await rowFor(event.data);
      if (!row) return 200;
      const detail =
        event.type === 'email.bounced'
          ? [event.data.bounce.type, event.data.bounce.subType].filter(Boolean).join('/')
          : event.type === 'email.failed'
            ? event.data.failed.reason
            : event.data.suppressed.type;
      const error = `${event.type.slice('email.'.length)}${detail ? `: ${detail}` : ''}`;
      await db()
        .update(message)
        .set({ status: 'failed', error: error.slice(0, 200) })
        .where(eq(message.id, row.id));
      return 200;
    }
    case 'email.complained': {
      const row = await rowFor(event.data);
      if (!row) return 200;
      // Marked as spam: an unsubscribe in all but name. Only a complaint newer than the
      // guest's consent counts, so a redelivered old event cannot undo a resubscribe.
      const complainedAt = validDate(event.created_at) ?? new Date();
      await db()
        .update(customer)
        .set({ emailOptedOutAt: complainedAt })
        .where(
          and(
            eq(customer.id, row.customerId),
            isNull(customer.emailOptedOutAt),
            lte(customer.emailConsentAt, complainedAt),
          ),
        );
      return 200;
    }
    default:
      // Delivered, opened, clicked and the rest: acknowledged, not recorded.
      return 200;
  }
}

/**
 * The row an event is about: by the provider id, or by the `message_id` tag for a row whose
 * settle never wrote one. Never by tag when the row has since been sent again under a new id,
 * or a late bounce for the old send would fail the new one.
 */
async function rowFor(data: { email_id: string; tags?: Record<string, string> }) {
  const columns = { id: message.id, customerId: message.customerId };
  const [byProvider] = await db()
    .select(columns)
    .from(message)
    .where(eq(message.providerId, data.email_id))
    .limit(1);
  if (byProvider) return byProvider;
  const tagged = data.tags?.message_id;
  if (!tagged) return undefined;
  const [byTag] = await db()
    .select(columns)
    .from(message)
    .where(and(eq(message.id, tagged), isNull(message.providerId)))
    .limit(1);
  return byTag;
}

function validDate(value: string | undefined): Date | null {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}
