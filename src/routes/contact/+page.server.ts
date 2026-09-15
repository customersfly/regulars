import { fail } from '@sveltejs/kit';
import { CONTACT_EMAIL } from '$lib/constants';
import { platformNotifyRecipients } from '$lib/server/email/recipients';
import { sendEmail } from '$lib/server/email/resend';
import { contactMessageEmail } from '$lib/server/email/templates/contact-message';
import { consumeRateLimit } from '$lib/server/rate-limit';
import { toE164 } from '$lib/server/sms/phone';
import { EMAIL_RE } from '$lib/server/validation';
import type { Actions } from './$types';

/**
 * The public contact form. It writes no rows, so a send Resend refuses is a
 * message lost: the failure path says so and hands over the address.
 */

const MESSAGE_MIN = 10;
const MESSAGE_MAX = 4000;
const NAME_MAX = 120;
const FIELD_MAX = 160;

const CONTACT_LOST = `That didn't send. Please email ${CONTACT_EMAIL} directly. We'd hate to miss you.`;

interface ContactValues {
  name: string;
  email: string;
  restaurant: string;
  phone: string;
  message: string;
}

/** What the form posts back on a failure, so nothing typed is lost. */
function values(form: FormData): ContactValues {
  const field = (key: string) => (form.get(key)?.toString() ?? '').trim();
  return {
    name: field('name'),
    email: field('email'),
    restaurant: field('restaurant'),
    phone: field('phone'),
    message: field('message')
  };
}

export const actions: Actions = {
  default: async (event) => {
    const form = await event.request.formData();
    const input = values(form);

    // Honeypot, answered with success rather than an error a bot could learn from.
    if ((form.get('website')?.toString() ?? '').trim()) {
      return { sent: true as const, name: input.name };
    }

    if (!input.name) {
      return fail(400, { ...input, error: 'Please tell us your name.', field: 'name' as const });
    }
    if (!EMAIL_RE.test(input.email)) {
      return fail(400, {
        ...input,
        error: 'Please enter an email address we can reply to.',
        field: 'email' as const
      });
    }
    if (input.message.length < MESSAGE_MIN) {
      return fail(400, {
        ...input,
        error: 'Please write a line or two about what you need.',
        field: 'message' as const
      });
    }
    if (
      input.message.length > MESSAGE_MAX ||
      input.name.length > NAME_MAX ||
      input.restaurant.length > FIELD_MAX ||
      input.phone.length > FIELD_MAX
    ) {
      return fail(400, {
        ...input,
        error: 'That message is longer than the form takes. Please trim it, or email us.',
        field: 'message' as const
      });
    }

    // Consumed only after validation, so a mistyped address costs nobody their allowance.
    const email = input.email.toLowerCase();
    const withinIp = await consumeRateLimit(`contact:ip:${event.getClientAddress()}`, 5, 3600);
    const withinEmail = await consumeRateLimit(`contact:email:${email}`, 5, 3600);
    const withinGlobal = await consumeRateLimit('contact:global', 300, 86_400);
    if (!withinIp || !withinEmail || !withinGlobal) {
      return fail(429, {
        ...input,
        error: `That's a lot of messages in one go. Try again in an hour, or email ${CONTACT_EMAIL}.`,
        field: null
      });
    }

    const recipients = platformNotifyRecipients();
    if (recipients.length === 0) {
      // Not silent, unlike the job-health alerts that share this list: a person is waiting.
      console.error('contact: LEAD_NOTIFY_EMAIL is empty, the message has nowhere to go');
      return fail(500, { ...input, error: CONTACT_LOST, field: null });
    }

    const alert = contactMessageEmail({
      name: input.name,
      email,
      restaurant: input.restaurant || null,
      // Normalized when it parses; as typed otherwise, since nothing texts it.
      phone: toE164(input.phone) ?? (input.phone || null),
      message: input.message
    });
    // EMAIL_FROM is send-only, so without `replyTo` a reply reaches nobody.
    const sent = await sendEmail(recipients, { ...alert, replyTo: email });
    if (!sent.ok) {
      return fail(502, { ...input, error: CONTACT_LOST, field: null });
    }

    return { sent: true as const, name: input.name };
  }
};
