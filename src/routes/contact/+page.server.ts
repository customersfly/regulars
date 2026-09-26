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

const field = (form: FormData, key: string) => (form.get(key)?.toString() ?? '').trim();

/** What the form posts back on a failure, so nothing typed is lost. */
function values(form: FormData) {
  return {
    name: field(form, 'name'),
    email: field(form, 'email'),
    restaurant: field(form, 'restaurant'),
    phone: field(form, 'phone'),
    message: field(form, 'message')
  };
}

export const actions: Actions = {
  default: async (event) => {
    const form = await event.request.formData();
    const input = values(form);
    // `about` is the input the error is shown under; null puts it above the button.
    const refuse = (status: number, error: string, about: 'name' | 'email' | 'message' | null) =>
      fail(status, { ...input, error, field: about });

    // Honeypot, answered with success rather than an error a bot could learn from.
    if (field(form, 'website')) return { sent: true as const, name: input.name };

    if (!input.name) return refuse(400, 'Please tell us your name.', 'name');
    if (!EMAIL_RE.test(input.email)) {
      return refuse(400, 'Please enter an email address we can reply to.', 'email');
    }
    if (input.message.length < MESSAGE_MIN) {
      return refuse(400, 'Please write a line or two about what you need.', 'message');
    }
    if (
      input.message.length > MESSAGE_MAX ||
      input.name.length > NAME_MAX ||
      input.restaurant.length > FIELD_MAX ||
      input.phone.length > FIELD_MAX
    ) {
      return refuse(
        400,
        'That message is longer than the form takes. Please trim it, or email us.',
        'message'
      );
    }

    // Consumed only after validation, so a mistyped address costs nobody their allowance.
    const email = input.email.toLowerCase();
    const withinIp = await consumeRateLimit(`contact:ip:${event.getClientAddress()}`, 5, 3600);
    const withinEmail = await consumeRateLimit(`contact:email:${email}`, 5, 3600);
    const withinGlobal = await consumeRateLimit('contact:global', 300, 86_400);
    if (!withinIp || !withinEmail || !withinGlobal) {
      return refuse(
        429,
        `That's a lot of messages in one go. Try again in an hour, or email ${CONTACT_EMAIL}.`,
        null
      );
    }

    const recipients = platformNotifyRecipients();
    if (recipients.length === 0) {
      // Not silent, unlike the job-health alerts that share this list: a person is waiting.
      console.error('contact: LEAD_NOTIFY_EMAIL is empty, the message has nowhere to go');
      return refuse(500, CONTACT_LOST, null);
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
    if (!sent.ok) return refuse(502, CONTACT_LOST, null);

    return { sent: true as const, name: input.name };
  }
};
