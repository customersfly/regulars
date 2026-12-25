import { error, invalid } from '@sveltejs/kit';
import { form, getRequestEvent } from '$app/server';
import { DEMO_OFFER_COOKIE, DEMO_OFFER_COOKIE_MAX_AGE } from '#lib/demo.js';
import { toE164 } from '#lib/phone.js';
import { birthdayOf, signupSchema } from '#lib/signup.js';
import { enroll, restaurantBySlug } from '#lib/server/enrollment.js';

/**
 * The signup form. Public by design: the send caps in `enroll` are the guard. The slug is the
 * restaurant the page was opened for, validated like any field.
 */
export const signUp = form(signupSchema, async (input, issue) => {
  const r = await restaurantBySlug(input.slug);
  if (!r) error(404, 'We can’t find this restaurant');
  const event = getRequestEvent();
  const birthday = birthdayOf(input.birthdayMonth, input.birthdayDay);

  const outcome = await enroll(
    r,
    {
      name: input.name,
      email: input.email,
      phone: toE164(input.phone)!,
      birthdayMonth: birthday?.month ?? null,
      birthdayDay: birthday?.day ?? null,
      via: input.via,
      ref: input.ref,
    },
    { origin: event.url.origin, clientAddress: event.getClientAddress() },
  );

  switch (outcome.status) {
    case 'unavailable':
      error(500, 'This signup page is not fully set up yet.');
    case 'limited':
      invalid(
        r.isDemo
          ? 'You’ve reached the demo’s email limit. Please try again in an hour.'
          : 'You’ve made too many requests. Please try again in an hour.',
      );
    case 'untextable':
      invalid(issue.phone(outcome.message));
    case 'conflict':
      invalid('Looks like you just signed up. Check your email.');
    case 'confirm':
      return outcome;
  }
  // Only the demo hands a token back, and keeps it for the walkthrough.
  if (outcome.token) {
    event.cookies.set(DEMO_OFFER_COOKIE, outcome.token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      maxAge: DEMO_OFFER_COOKIE_MAX_AGE,
    });
  }
  return outcome;
});
