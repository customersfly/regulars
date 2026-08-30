import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '../../tests/support/db';
import {
  makeCustomer,
  makeMember,
  makeOffer,
  makeRestaurant,
  makeUser,
  makeWelcome
} from '../../tests/support/seed';
import { load } from './+page.server';

/**
 * The chooser is a fork — through, chooser, or refusal — and the empty case
 * forks again by role: an owner with no restaurants has an account problem,
 * an admin on a system with no restaurants does not, and telling the admin
 * "this account isn't linked" would be a wrong sentence about an account that
 * is never linked to anything.
 *
 * Once it does render, it draws each restaurant rather than listing its name,
 * so the load owes every card its figures. The assertions below are on that
 * payload, since a card silently reading zero for a restaurant with guests is
 * a wrong page that renders perfectly.
 */

const eventFor = (user: unknown) =>
  ({
    locals: { user },
    url: new URL('https://test.local/dashboard')
  }) as unknown as Parameters<typeof load>[0];

/** SvelteKit's `error`/`redirect` throw; this reads what they threw. */
async function thrownBy(fn: () => unknown) {
  try {
    await fn();
    return null;
  } catch (e) {
    return e as { status?: number; location?: string };
  }
}

describe('/dashboard chooser', () => {
  beforeEach(resetDb);

  it('sends the owner of one restaurant straight through', async () => {
    const rest = await makeRestaurant();
    const owner = await makeUser();
    await makeMember(owner.id, rest.id);

    const thrown = await thrownBy(() => load(eventFor(owner)));

    expect(thrown?.status).toBe(302);
    expect(thrown?.location).toBe(`/dashboard/${rest.slug}`);
  });

  it('offers an admin every restaurant, flagged as the admin view', async () => {
    await makeRestaurant();
    await makeRestaurant();
    const admin = await makeUser({ role: 'admin' });

    const data = (await load(eventFor(admin))) as { restaurants: unknown[]; admin: boolean };

    expect(data.restaurants).toHaveLength(2);
    expect(data.admin).toBe(true);
  });

  it('draws each restaurant with its mark, its state and its figures', async () => {
    const busy = await makeRestaurant({ name: 'Alpha', logoKey: 'logos/alpha' });
    const quiet = await makeRestaurant({ name: 'Zulu', pausedAt: new Date() });
    const { campaign } = await makeWelcome(busy.id);
    const guest = await makeCustomer(busy.id);
    await makeOffer(
      { restaurantId: busy.id, customerId: guest.id, campaignId: campaign.id },
      { clickedAt: new Date() }
    );
    const admin = await makeUser({ role: 'admin' });

    const data = (await load(eventFor(admin))) as {
      restaurants: {
        name: string;
        logoKey: string | null;
        paused: boolean;
        vips: number;
        clicks: number;
        lastSignup: string | null;
        signupDays: readonly number[];
      }[];
    };

    const [alpha, zulu] = data.restaurants;
    expect(alpha.name).toBe('Alpha');
    expect(alpha.logoKey).toBe('logos/alpha');
    expect(alpha.paused).toBe(false);
    expect(alpha.vips).toBe(1);
    expect(alpha.clicks).toBe(1);
    // A finished string, never the instant: the browser would re-derive the
    // age against a clock that is not the one the row was written by.
    expect(alpha.lastSignup).toBe('just now');
    // Today's signup lands in the last slot — the series reads oldest first.
    expect(alpha.signupDays.at(-1)).toBe(1);

    // A restaurant nobody has signed up to is a week of zeroes rather than a
    // missing series, so every card draws the same shape.
    expect(zulu.paused).toBe(true);
    expect(zulu.vips).toBe(0);
    expect(zulu.lastSignup).toBeNull();
    expect(zulu.signupDays).toHaveLength(alpha.signupDays.length);
    expect(zulu.signupDays.every((n) => n === 0)).toBe(true);
  });

  it('still refuses an owner with no restaurants', async () => {
    const owner = await makeUser();
    expect((await thrownBy(() => load(eventFor(owner))))?.status).toBe(403);
  });

  it('sends an admin on an empty system to /admin, not a 403 about linking', async () => {
    // Pre-launch reality: an admin can sign in before the first restaurant
    // exists, and the header offers them this page. "This account isn't
    // linked to a restaurant yet" is false for them; /admin is where
    // restaurants are created.
    const admin = await makeUser({ role: 'admin' });

    const thrown = await thrownBy(() => load(eventFor(admin)));

    expect(thrown?.status).toBe(302);
    expect(thrown?.location).toBe('/admin');
  });
});
