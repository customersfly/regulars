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
 * The public contact form. It writes no rows: a message is an email to the
 * team, not a record the app does anything with, and `demo_lead` is keyed one
 * row per address for a flow that has no message body to keep. The consequence
 * is that a send Resend refuses is a message lost — which is why the failure
 * path says so on screen and hands over will@customersfly.com, instead of the
 * usual "we'll be in touch" that would be a lie here.
 */

const MESSAGE_MIN = 10;
const MESSAGE_MAX = 4000;
const NAME_MAX = 120;
const FIELD_MAX = 160;

const CONTACT_LOST = `That didn't send. Please email ${CONTACT_EMAIL} directly — we'd hate to miss you.`;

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

    // Honeypot. Hidden from people and from screen readers, so anything in it
    // came from something filling every input on the page. Answered with the
    // success the bot is looking for rather than an error it could learn from,
    // and nothing is sent.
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

    // Three limits, the same shape every other public send path uses (see the
    // sign-in form): per-IP catches one machine hammering the form, per-address
    // caps how much mail one claimed sender can generate, and the daily global
    // backstops both for the botnet that rotates IPs. Consumed only after
    // validation, so a mistyped address costs nobody their allowance.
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
      // Nobody configured to receive it. Silence is the right behaviour for the
      // job-health alerts that share this list, and the wrong one here: the
      // person is waiting for an answer that would never come.
      console.error('contact: LEAD_NOTIFY_EMAIL is empty, the message has nowhere to go');
      return fail(500, { ...input, error: CONTACT_LOST, field: null });
    }

    const alert = contactMessageEmail({
      name: input.name,
      email,
      restaurant: input.restaurant || null,
      // Normalized when it parses, so the number is dialable straight from the
      // inbox; as typed otherwise, since a number we can't parse is still worth
      // reading — nothing texts it, so it only has to be legible.
      phone: toE164(input.phone) ?? (input.phone || null),
      message: input.message
    });
    // Hitting Reply on the alert answers the person who wrote in. EMAIL_FROM is
    // send-only, so without this the reply reaches nobody.
    const sent = await sendEmail(recipients, { ...alert, replyTo: email });
    if (!sent.ok) {
      return fail(502, { ...input, error: CONTACT_LOST, field: null });
    }

    return { sent: true as const, name: input.name };
  }
};
