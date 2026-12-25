import { invalid } from '@sveltejs/kit';
import { form, getRequestEvent } from '$app/server';
import * as v from 'valibot';
import { brand } from '#lib/brand.js';
import { contactProblems, sendContactMessage } from '#lib/server/contact.js';

const text = v.pipe(v.optional(v.string(), ''), v.trim());

// Public by design: the honeypot and the rate limits in `sendContactMessage` are the guard.
export const sendMessage = form(
  v.object({
    name: text,
    email: text,
    restaurant: text,
    phone: text,
    message: text,
    website: text,
  }),
  async ({ website, ...input }, issue) => {
    // The honeypot is answered like a sent message: an error would teach a bot which field it was.
    if (website) return { sent: true as const, name: input.name };

    const problems = contactProblems(input);
    if (problems.length) invalid(...problems.map(([field, message]) => issue[field](message)));

    const outcome = await sendContactMessage(input, getRequestEvent().getClientAddress());
    if (outcome === 'limited') {
      invalid(
        `That’s a lot of messages at once. Try again in an hour, or email ${brand.contactEmail}.`,
      );
    }
    if (outcome === 'lost') {
      invalid(`Your message didn’t send. Please email it to ${brand.contactEmail} instead.`);
    }
    return { sent: true as const, name: input.name };
  },
);
