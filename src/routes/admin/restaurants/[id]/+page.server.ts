import { fail } from '@sveltejs/kit';
import { and, asc, eq, isNotNull, or } from 'drizzle-orm';
import { restaurantOf } from '#lib/server/access.js';
import { db } from '#lib/server/db/index.js';
import { restaurant, restaurantMember, user } from '#lib/server/db/schema.js';
import { ensureAutomations } from '#lib/server/automations.js';
import { isPlacesConfigured } from '#lib/server/places.js';
import { parseRestaurantSettings } from '#lib/server/restaurant-form.js';
import { hasOrderingWay, redeemsOnline } from '#lib/redemption.js';
import { SETUP_CHECKS, setupGaps } from '#lib/server/setup-state.js';
import { logError } from '#lib/server/log.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const row = restaurantOf(event);

  const owners = await db
    .select({ id: user.id, email: user.email, name: user.name })
    .from(restaurantMember)
    .innerJoin(user, eq(user.id, restaurantMember.userId))
    .where(and(eq(restaurantMember.restaurantId, row.id), eq(user.role, 'owner')))
    .orderBy(asc(user.email));

  return {
    restaurant: row,
    owners,
    // The same call the list makes, so the two pages agree on "ready".
    setup: setupGaps({ ...row, hasOwner: owners.length > 0 }),
    // A component cannot import `#lib/server`, so the list travels with the data.
    setupChecks: SETUP_CHECKS,
    placesEnabled: isPlacesConfigured(),
    timezones: Intl.supportedValuesOf('timeZone')
  };
};

export const actions: Actions = {
  /**
   * The provisioning facts, and nothing an owner edits: `parseRestaurantSettings`
   * returns exactly the columns written, so a post carrying owner fields reaches none.
   */
  save: async (event) => {
    const row = restaurantOf(event);

    const form = parseRestaurantSettings(await event.request.formData());
    if (form.message) return fail(400, { message: form.message });

    // A switch to a mode with an online door needs an ordering site or a phone
    // for orders already stored, or every sent link 404s. Only a switch is
    // refused, never a save that leaves the mode alone. The write re-checks it,
    // since the owner may be clearing a field while this form is open.
    const switching = form.parsed.redemption !== row.redemption;
    const noWayToOrder = {
      message:
        "This restaurant has no ordering site or phone for orders yet. Add one from the owner's Settings first, then change the mode."
    };
    if (switching && !hasOrderingWay({ ...row, redemption: form.parsed.redemption })) {
      return fail(400, noWayToOrder);
    }

    try {
      const written = await db
        .update(restaurant)
        .set(form.parsed)
        .where(
          and(
            eq(restaurant.id, row.id),
            switching && redeemsOnline(form.parsed.redemption)
              ? or(isNotNull(restaurant.orderingUrl), isNotNull(restaurant.orderingPhone))
              : undefined
          )
        )
        .returning({ id: restaurant.id });
      if (written.length === 0) return fail(400, noWayToOrder);
    } catch (e) {
      logError('admin: saving restaurant failed', e);
      return fail(500, { message: "Couldn't save those changes." });
    }

    // A welcome left with nothing to issue, and a birthday or referral
    // programme this restaurant never got: this save is the way back. The save
    // itself has landed, so a failed repair is logged, not reported.
    try {
      await ensureAutomations(row.id);
    } catch (e) {
      logError('admin: repairing automations failed', e);
    }

    return { saved: true as const };
  }
};
