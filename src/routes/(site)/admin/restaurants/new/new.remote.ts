import { redirect } from '@sveltejs/kit';
import { form, query } from '$app/server';
import * as v from 'valibot';
import { requireAdmin } from '#lib/server/guards.js';
import { isPlacesConfigured } from '#lib/server/places.js';
import { refuse } from '#lib/server/refuse.js';
import { createRestaurant as create } from '#lib/server/restaurants.js';
import { LOGO_ACCEPT } from '#lib/server/upload-rules.js';

const text = v.optional(v.string(), '');

/** What the form needs before anything is typed. */
export const getNewRestaurantForm = query(async () => {
  requireAdmin();
  return {
    timezones: Intl.supportedValuesOf('timeZone'),
    placesEnabled: isPlacesConfigured(),
    logoAccept: LOGO_ACCEPT,
  };
});

/** All three steps in one POST, so the logo travels with the rest. */
export const createRestaurant = form(
  v.object({
    name: text,
    slug: text,
    timezone: text,
    address: text,
    googlePlaceId: text,
    googleReviewUrl: text,
    redemption: text,
    orderingUrl: text,
    orderingPhone: text,
    offerDescription: text,
    welcomePromoCode: text,
    contactEmail: text,
    logo: v.optional(v.file()),
  }),
  async ({ logo, ...input }, issue) => {
    requireAdmin();
    const outcome = await create(input, logo);
    if ('problems' in outcome) refuse(issue, outcome.problems);
    redirect(303, `/admin/restaurants/${outcome.id}`);
  },
);
