import { error, fail } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.js';
import { restaurant, type Restaurant } from '#lib/server/db/schema.js';
import {
  captureDemoLead,
  DEMO_COOKIE_MAX_AGE,
  DEMO_OFFER_COOKIE,
  DEMO_SLUG,
  ensureDemoRestaurant
} from '#lib/server/demo.js';
import { attributionFor, enroll, parseSignup, welcomeFor } from '#lib/server/enrollment.js';
import { VIA_PARAM } from '#lib/server/partners.js';
import { REF_PARAM } from '#lib/server/referrals.js';
import { formText } from '#lib/server/validation.js';
import type { Actions, PageServerLoad } from './$types';

// The signup page: the form in, a response out. Who the guest is, what may
// change about them, who gets the credit and what they are sent is
// `enrollment.ts`.

async function findRestaurant(slug: string): Promise<Restaurant | undefined> {
  const [found] = await db.select().from(restaurant).where(eq(restaurant.slug, slug)).limit(1);
  if (found) return found;
  // Self-heals on a fresh database
  if (slug === DEMO_SLUG) return ensureDemoRestaurant();
  return undefined;
}

/** Every restaurant has a welcome campaign; its absence is broken data, not a case to handle. */
const NOT_SET_UP = 'This signup page is not fully set up yet.';

export const load: PageServerLoad = async ({ params, url }) => {
  const found = await findRestaurant(params.slug);
  if (!found) error(404, 'We can’t find this restaurant');
  const [welcome, credit] = await Promise.all([
    welcomeFor(found),
    attributionFor(found, {
      via: url.searchParams.get(VIA_PARAM) ?? '',
      ref: url.searchParams.get(REF_PARAM) ?? ''
    })
  ]);
  if (!welcome) error(500, NOT_SET_UP);
  return {
    /** A key, never an id; the action resolves it again rather than trusting the hidden field. */
    via: credit.partner?.key ?? null,
    /** A friend's code, on the same terms as `via`. It wins when a link carries both. */
    ref: credit.referrer?.referralCode ?? null,
    /** The friend's first name, for the page's greeting. Never more of them than that. */
    invitedBy: credit.referrer?.firstName || null,
    restaurant: {
      name: found.name,
      // In the set's order: the page names a lone gift and numbers several.
      offerDescriptions: welcome.offers.map((o) => o.description),
      logoKey: found.logoKey,
      /** The restaurant's ink for the guest paper (`#lib/guest-accent.js`). */
      accent: found.accent,
      isDemo: found.isDemo
    }
  };
};

export const actions: Actions = {
  default: async (event) => {
    const rest = await findRestaurant(event.params.slug);
    if (!rest) error(404, 'We can’t find this restaurant');

    const formData = await event.request.formData();
    // As typed, for the form to show again; `parseSignup` normalises.
    const values = {
      name: formText(formData, 'name'),
      email: formText(formData, 'email'),
      phone: formText(formData, 'phone'),
      birthdayMonth: formText(formData, 'birthdayMonth'),
      birthdayDay: formText(formData, 'birthdayDay'),
      lead: formData.get('lead') === 'on'
    };

    const parsed = parseSignup({
      ...values,
      consent: formData.get('consent') === 'on',
      via: formText(formData, VIA_PARAM),
      ref: formText(formData, REF_PARAM)
    });
    // `field` names the input a message is about; a message with no field is
    // about the whole signup.
    if ('problem' in parsed) return fail(400, { values, ...parsed.problem });

    const outcome = await enroll(rest, parsed.input, {
      origin: event.url.origin,
      clientAddress: event.getClientAddress()
    });

    if (outcome.status === 'unavailable') error(500, NOT_SET_UP);
    if (outcome.status === 'limited') {
      return fail(429, {
        values,
        message: rest.isDemo
          ? 'You’ve reached the demo’s email limit. Please try again in an hour.'
          : 'You’ve made too many requests. Please try again in an hour.'
      });
    }
    if (outcome.status === 'conflict') {
      return fail(409, { values, message: 'Looks like you just signed up. Check your email.' });
    }

    if (rest.isDemo && values.lead) {
      const { name, email, phone } = parsed.input;
      await captureDemoLead(name, email, phone);
    }

    // The copy says "check your email", never "you unsubscribed": the reason
    // belongs in the inbox.
    if (outcome.status === 'confirm') return { status: 'confirm' as const };

    const { status, token, emailSent, smsSent } = outcome;
    // Only a new demo signup is handed its token, and keeps it for the walkthrough.
    if (token) {
      event.cookies.set(DEMO_OFFER_COOKIE, token, {
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        maxAge: DEMO_COOKIE_MAX_AGE
      });
      return { status, token, emailSent, smsSent };
    }
    return { status, emailSent, smsSent };
  }
};
