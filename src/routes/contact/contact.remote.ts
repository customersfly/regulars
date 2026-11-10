import { invalid } from '@sveltejs/kit';
import { form, getRequestEvent } from '$app/server';
import * as v from 'valibot';
import { CONTACT_EMAIL, CONTACT_MESSAGE_MAX } from '#lib/constants.js';
import { platformNotifyRecipients } from '#lib/server/email/recipients.js';
import { sendEmail } from '#lib/server/email/resend.js';
import { contactMessageEmail } from '#lib/server/email/templates/contact-message.js';
import { consumeRateLimit } from '#lib/server/rate-limit.js';
import { toE164 } from '#lib/phone.js';
import { EMAIL_RE, text } from '#lib/server/validation.js';

/**
 * The public contact form. It writes no rows, so a send Resend refuses is a
 * message lost: the failure path says so and hands over the address.
 */

const MESSAGE_MIN = 10;
const NAME_MAX = 120;
const FIELD_MAX = 160;

const CONTACT_LOST = `That didn’t send. Please email ${CONTACT_EMAIL} directly. We’d hate to miss you.`;

// Every field is free text here: what is wrong with each is said below, all at once.
const Contact = v.object({
  name: text,
  email: text,
  restaurant: text,
  phone: text,
  message: text,
  // Honeypot, off-screen on the page.
  website: text
});

export const sendMessage = form(Contact, async (input, issue) => {
  // Honeypot, answered with success rather than an error a bot could learn from.
  if (input.website) return { sent: true as const, name: input.name };

  // Every field that is wrong, in the order the form shows them, so one post reports them all.
  const issues = [];
  if (!input.name) issues.push(issue.name('Please tell us your name.'));
  else if (input.name.length > NAME_MAX) {
    issues.push(issue.name('That name is longer than the form takes.'));
  }
  if (!EMAIL_RE.test(input.email)) {
    issues.push(issue.email('Please enter an email address we can reply to.'));
  }
  // Each over-long field is named under itself, not blamed on the message.
  if (input.restaurant.length > FIELD_MAX) {
    issues.push(issue.restaurant('That restaurant name is longer than the form takes.'));
  }
  if (input.phone.length > FIELD_MAX) {
    issues.push(issue.phone('That number is longer than the form takes.'));
  }
  if (input.message.length < MESSAGE_MIN) {
    issues.push(issue.message('Please write a line or two about what you need.'));
  } else if (input.message.length > CONTACT_MESSAGE_MAX) {
    issues.push(
      issue.message('That message is longer than the form takes. Please trim it, or email us.')
    );
  }
  if (issues.length > 0) invalid(...issues);

  // Consumed only after validation, so a mistyped address costs nobody their
  // allowance; narrowest first, stopping at the first refusal, so a client over
  // its own cap cannot go on spending the one the whole form shares.
  const email = input.email.toLowerCase();
  const ip = getRequestEvent().getClientAddress();
  const allowed =
    (await consumeRateLimit(`contact:ip:${ip}`, 5, 3600)) &&
    (await consumeRateLimit(`contact:email:${email}`, 5, 3600)) &&
    (await consumeRateLimit('contact:global', 300, 86_400));
  if (!allowed) {
    invalid(`That’s a lot of messages in one go. Try again in an hour, or email ${CONTACT_EMAIL}.`);
  }

  const recipients = platformNotifyRecipients();
  if (recipients.length === 0) {
    // Not silent, unlike the job-health alerts that share this list: a person is waiting.
    console.error('contact: LEAD_NOTIFY_EMAIL is empty, the message has nowhere to go');
    invalid(CONTACT_LOST);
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
  if (!sent.ok) invalid(CONTACT_LOST);

  return { sent: true as const, name: input.name };
});
