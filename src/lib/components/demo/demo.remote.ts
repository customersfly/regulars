import { invalid, redirect } from '@sveltejs/kit';
import { form, getRequestEvent } from '$app/server';
import * as v from 'valibot';
import { brand } from '#lib/brand.js';
import { DEMO_OFFER_COOKIE } from '#lib/demo.js';
import { captureLead, ensureDemoRestaurant, leadProblems, startOver } from '#lib/server/demo.js';

const text = v.pipe(v.optional(v.string(), ''), v.trim());

/**
 * "I run a restaurant": a demo visitor asking to hear more. Public by design: the honeypot and
 * the rate limits in `captureLead` are the guard.
 */
export const askAboutIt = form(
  v.object({ name: text, email: text, phone: text, website: text }),
  async ({ website, ...input }, issue) => {
    // A bot is answered like anyone else: an error would teach it which field it was.
    if (website) return { saved: true as const, name: input.name };
    const problems = leadProblems(input);
    if (problems.length) invalid(...problems.map(([field, message]) => issue[field](message)));
    if ((await captureLead(input, getRequestEvent().getClientAddress())) === 'limited') {
      invalid(`That’s a lot at once. Try again in an hour, or write to ${brand.contactEmail}.`);
    }
    return { saved: true as const, name: input.name };
  },
);

/** Forgets the visitor's demo guest and cookie, and goes back to the start. */
export const startAgain = form(async () => {
  const { cookies } = getRequestEvent();
  const r = await ensureDemoRestaurant();
  await startOver(r.id, cookies.get(DEMO_OFFER_COOKIE));
  cookies.delete(DEMO_OFFER_COOKIE, { path: '/' });
  redirect(303, '/demo');
});
