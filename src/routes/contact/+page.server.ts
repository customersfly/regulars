import { fail } from '@sveltejs/kit';
import { CONTACT_EMAIL, CONTACT_MESSAGE_MAX } from '#lib/constants.js';
import { platformNotifyRecipients } from '#lib/server/email/recipients.js';
import { sendEmail } from '#lib/server/email/resend.js';
import { contactMessageEmail } from '#lib/server/email/templates/contact-message.js';
import { consumeRateLimit } from '#lib/server/rate-limit.js';
import { toE164 } from '#lib/server/sms/phone.js';
import { EMAIL_RE, formText } from '#lib/server/validation.js';
import type { Actions } from './$types';

/**
 * The public contact form. It writes no rows, so a send Resend refuses is a
 * message lost: the failure path says so and hands over the address.
 */

const MESSAGE_MIN = 10;
const NAME_MAX = 120;
const FIELD_MAX = 160;

const CONTACT_LOST = `That didn’t send. Please email ${CONTACT_EMAIL} directly. We’d hate to miss you.`;

/** What the form posts back on a failure, so nothing typed is lost. */
function values(form: FormData) {
  return {
    name: formText(form, 'name'),
    email: formText(form, 'email'),
    restaurant: formText(form, 'restaurant'),
    phone: formText(form, 'phone'),
    message: formText(form, 'message')
  };
}

/** The fields a refusal can be about; each is checked, so one post reports them all. */
type Field = 'name' | 'email' | 'restaurant' | 'phone' | 'message';

/** Every field that is wrong, keyed by field, in the order the form shows them. */
function fieldErrors(input: ReturnType<typeof values>): Partial<Record<Field, string>> {
  const errors: Partial<Record<Field, string>> = {};
  if (!input.name) errors.name = 'Please tell us your name.';
  else if (input.name.length > NAME_MAX) errors.name = 'That name is longer than the form takes.';
  if (!EMAIL_RE.test(input.email)) {
    errors.email = 'Please enter an email address we can reply to.';
  }
  // Each over-long field is named under itself, not blamed on the message.
  if (input.restaurant.length > FIELD_MAX) {
    errors.restaurant = 'That restaurant name is longer than the form takes.';
  }
  if (input.phone.length > FIELD_MAX) errors.phone = 'That number is longer than the form takes.';
  if (input.message.length < MESSAGE_MIN) {
    errors.message = 'Please write a line or two about what you need.';
  } else if (input.message.length > CONTACT_MESSAGE_MAX) {
    errors.message = 'That message is longer than the form takes. Please trim it, or email us.';
  }
  return errors;
}

export const actions: Actions = {
  default: async (event) => {
    const form = await event.request.formData();
    const input = values(form);
    // A refusal about the whole message, shown above the button.
    const refuse = (status: number, error: string) =>
      fail(status, { ...input, errors: {} as Partial<Record<Field, string>>, error });

    // Honeypot, answered with success rather than an error a bot could learn from.
    if (formText(form, 'website')) return { sent: true as const, name: input.name };

    const errors = fieldErrors(input);
    if (Object.keys(errors).length > 0) return fail(400, { ...input, errors, error: null });

    // Consumed only after validation, so a mistyped address costs nobody their allowance.
    const email = input.email.toLowerCase();
    const withinIp = await consumeRateLimit(`contact:ip:${event.getClientAddress()}`, 5, 3600);
    const withinEmail = await consumeRateLimit(`contact:email:${email}`, 5, 3600);
    const withinGlobal = await consumeRateLimit('contact:global', 300, 86_400);
    if (!withinIp || !withinEmail || !withinGlobal) {
      return refuse(
        429,
        `That’s a lot of messages in one go. Try again in an hour, or email ${CONTACT_EMAIL}.`
      );
    }

    const recipients = platformNotifyRecipients();
    if (recipients.length === 0) {
      // Not silent, unlike the job-health alerts that share this list: a person is waiting.
      console.error('contact: LEAD_NOTIFY_EMAIL is empty, the message has nowhere to go');
      return refuse(500, CONTACT_LOST);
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
    if (!sent.ok) return refuse(502, CONTACT_LOST);

    return { sent: true as const, name: input.name };
  }
};
