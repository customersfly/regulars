import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { offerTemplate, restaurant, restaurantMember, user } from '$lib/server/db/schema';
import { findAutomation } from '$lib/server/automations';
import { findRow, resetDb } from '../../../../tests/support/db';
import { formEvent, routeEvent } from '../../../../tests/support/requests';
import { thrownBy } from '../../../../tests/support/thrown';
import { emailSpy, resetProviders, sentTo } from '../../../../tests/support/providers';
import {
  makeAutomation,
  makeMember,
  makeRestaurant,
  makeUser,
  makeWelcome
} from '../../../../tests/support/seed';
import { actions } from './+page.server';

// The invite's account-creation path (`auth.api.createUser`) is not covered:
// nothing in the suite exercises Better Auth. Everything that decides whether
// to create is.

const eventFor = async (id: string, fields: Record<string, string>) =>
  (await routeEvent('/admin/restaurants/[id]', {
    user: await makeUser({ role: 'admin' }),
    params: { id },
    fields
  })) as unknown as Parameters<typeof actions.removeOwner>[0];

/** A `fail()` return, which is a value rather than a throw. */
type Failure = { status: number; data: Record<string, string | undefined> };

const membershipsOf = (userId: string) =>
  db
    .select({ restaurantId: restaurantMember.restaurantId })
    .from(restaurantMember)
    .where(eq(restaurantMember.userId, userId));

describe('inviteOwner', () => {
  beforeEach(resetDb);
  beforeEach(resetProviders);

  const FIELDS = { name: 'Dana Owner', email: 'dana@owner.test' };

  it('gives an existing owner this restaurant without creating a second account', async () => {
    const here = await makeRestaurant();
    const elsewhere = await makeRestaurant();
    const owner = await makeUser({ email: 'dana@owner.test' });
    await makeMember(owner.id, elsewhere.id);

    const result = await actions.inviteOwner(await eventFor(here.id, FIELDS));

    expect(result).toEqual({ invited: true, email: 'dana@owner.test', emailSent: true });
    expect((await membershipsOf(owner.id)).map((m) => m.restaurantId).sort()).toEqual(
      [elsewhere.id, here.id].sort()
    );
    expect(await db.select({ id: user.id }).from(user).where(eq(user.role, 'owner'))).toHaveLength(
      1
    );
    expect(await sentTo()).toEqual(['dana@owner.test']);
  });

  it('matches the address case-insensitively rather than creating a duplicate', async () => {
    const rest = await makeRestaurant();
    const owner = await makeUser({ email: 'dana@owner.test' });

    await actions.inviteOwner(await eventFor(rest.id, { ...FIELDS, email: '  Dana@Owner.TEST ' }));

    expect(await membershipsOf(owner.id)).toHaveLength(1);
    expect(await db.select({ id: user.id }).from(user).where(eq(user.role, 'owner'))).toHaveLength(
      1
    );
  });

  it('is idempotent — inviting the same owner twice leaves one membership', async () => {
    const rest = await makeRestaurant();
    const owner = await makeUser({ email: 'dana@owner.test' });

    await actions.inviteOwner(await eventFor(rest.id, FIELDS));
    const second = await actions.inviteOwner(await eventFor(rest.id, FIELDS));

    expect(second).toEqual({ invited: true, email: 'dana@owner.test', emailSent: true });
    expect(await membershipsOf(owner.id)).toHaveLength(1);
  });

  it('refuses an admin address, saying why', async () => {
    const rest = await makeRestaurant();
    const admin = await makeUser({ email: 'dana@owner.test', role: 'admin' });

    const result = (await actions.inviteOwner(await eventFor(rest.id, FIELDS))) as Failure;

    expect(result.status).toBe(400);
    expect(result.data.inviteMessage).toContain('admin account');
    expect(await membershipsOf(admin.id)).toHaveLength(0);
    expect(await sentTo()).toEqual([]);
  });

  it('refuses any other non-owner account without guessing at a reason', async () => {
    // `role` is nullable, so "not an owner" carries no further information.
    const rest = await makeRestaurant();
    const other = await makeUser({ email: 'dana@owner.test', role: null });

    const result = (await actions.inviteOwner(await eventFor(rest.id, FIELDS))) as Failure;

    expect(result.status).toBe(400);
    expect(result.data.inviteMessage).toContain('not an owner');
    expect(await membershipsOf(other.id)).toHaveLength(0);
  });

  it('reports the account as created when only the invite email failed', async () => {
    const rest = await makeRestaurant();
    await makeUser({ email: 'dana@owner.test' });
    const email = await emailSpy();
    email.sendEmail.mockResolvedValue({ ok: false, error: 'nope' });

    const result = await actions.inviteOwner(await eventFor(rest.id, FIELDS));

    expect(result).toEqual({ invited: true, email: 'dana@owner.test', emailSent: false });
  });

  // `inviteMessage`, never `message`: the page renders `message` inside the settings form.
  it.each([
    ['an address that is not one', { ...FIELDS, email: 'dana at owner dot test' }],
    ['a missing name', { ...FIELDS, name: '   ' }]
  ])('fails on %s with a message the settings form will not claim', async (_label, fields) => {
    const rest = await makeRestaurant();

    const result = (await actions.inviteOwner(await eventFor(rest.id, fields))) as Failure;

    expect(result.status).toBe(400);
    expect(result.data.inviteMessage).toBeTruthy();
    expect(result.data.message).toBeUndefined();
    expect(await sentTo()).toEqual([]);
  });

  it('404s for a restaurant that does not exist', async () => {
    const thrown = await thrownBy(async () =>
      actions.inviteOwner(await eventFor('no-such-id', FIELDS))
    );
    expect(thrown?.status).toBe(404);
  });
});

describe('removeOwner', () => {
  beforeEach(resetDb);

  it('deletes the one membership and leaves the account and its other restaurants', async () => {
    const here = await makeRestaurant();
    const elsewhere = await makeRestaurant();
    const owner = await makeUser();
    await makeMember(owner.id, here.id);
    await makeMember(owner.id, elsewhere.id);

    const result = await actions.removeOwner(await eventFor(here.id, { userId: owner.id }));

    expect(result).toEqual({ removed: true, email: owner.email });
    expect((await membershipsOf(owner.id)).map((m) => m.restaurantId)).toEqual([elsewhere.id]);
    expect(await db.select({ id: user.id }).from(user).where(eq(user.id, owner.id))).toHaveLength(
      1
    );
  });

  it('leaves the other owners of the same restaurant alone', async () => {
    const rest = await makeRestaurant();
    const going = await makeUser();
    const staying = await makeUser();
    await makeMember(going.id, rest.id);
    await makeMember(staying.id, rest.id);

    await actions.removeOwner(await eventFor(rest.id, { userId: going.id }));

    expect(await membershipsOf(staying.id)).toHaveLength(1);
  });

  it('treats an owner already removed as done rather than failed', async () => {
    const rest = await makeRestaurant();
    const owner = await makeUser();

    const result = await actions.removeOwner(await eventFor(rest.id, { userId: owner.id }));

    expect(result).toEqual({ removed: true });
  });

  it('refuses a member that is not an owner', async () => {
    const rest = await makeRestaurant();
    const other = await makeUser({ role: 'admin' });
    await makeMember(other.id, rest.id);

    const result = (await actions.removeOwner(await eventFor(rest.id, { userId: other.id }))) as {
      status: number;
      data: Record<string, string>;
    };

    expect(result.status).toBe(400);
    // `removeMessage`, not `message`, for the same reason as `inviteMessage`.
    expect(result.data.removeMessage).toContain('Only owners');
    expect(result.data.message).toBeUndefined();
    expect(await membershipsOf(other.id)).toHaveLength(1);
  });

  it('404s for a restaurant that does not exist', async () => {
    const owner = await makeUser();
    const thrown = await thrownBy(async () =>
      actions.removeOwner(await eventFor('no-such-id', { userId: owner.id }))
    );
    expect(thrown?.status).toBe(404);
  });
});

describe('save', () => {
  beforeEach(resetDb);

  // The provisioning facts, the only fields the settings form carries.
  const FIELDS = {
    name: 'Testaurant Renamed',
    redemption: 'online',
    timezone: 'America/New_York',
    address: '12 Leonard St, Belmont, MA',
    googleReviewUrl: 'https://g.page/r/renamed/review'
  };

  const rowOf = (id: string) => findRow(restaurant, id);

  it('saves the provisioning facts', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);

    expect(await actions.save(await eventFor(rest.id, FIELDS))).toEqual({ saved: true });

    expect(await rowOf(rest.id)).toMatchObject({
      name: 'Testaurant Renamed',
      address: '12 Leonard St, Belmont, MA',
      googleReviewUrl: 'https://g.page/r/renamed/review',
      timezone: 'America/New_York'
    });
  });

  it('never touches what the owner edits, even when it is posted', async () => {
    const rest = await makeRestaurant({
      contactEmail: 'hello@test.local',
      logoKey: 'logo-old.png'
    });
    await makeWelcome(rest.id, {}, [{ description: 'A free starter', promoCode: 'START' }]);

    await actions.save(
      await eventFor(rest.id, {
        ...FIELDS,
        orderingUrl: 'https://evil.test',
        contactEmail: 'x@evil.test',
        offerDescription: 'Hijacked',
        welcomePromoCode: 'HIJACK',
        slug: 'smuggled'
      })
    );

    expect(await rowOf(rest.id)).toMatchObject({
      slug: rest.slug,
      orderingUrl: rest.orderingUrl,
      contactEmail: 'hello@test.local',
      logoKey: 'logo-old.png'
    });
    expect((await findAutomation(rest.id, 'welcome'))?.offers[0]).toMatchObject({
      description: 'A free starter',
      promoCode: 'START'
    });
  });

  it('fills in a missing birthday campaign as a draft, from the stored welcome text', async () => {
    // A routine save must not start texting the guests of a restaurant
    // provisioned before birthday offers existed.
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, {}, [{ description: 'A free tiramisù on your next visit' }]);

    await actions.save(await eventFor(rest.id, FIELDS));

    expect(await findAutomation(rest.id, 'birthday')).toMatchObject({
      status: 'draft',
      offers: [expect.objectContaining({ description: 'A free tiramisù on your next visit' })]
    });
  });

  it('leaves an existing birthday campaign alone, wording and switch both', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    await makeAutomation(rest.id, 'birthday', {}, [{ description: 'Something the owner wrote' }]);

    await actions.save(await eventFor(rest.id, FIELDS));

    expect(await findAutomation(rest.id, 'birthday')).toMatchObject({
      status: 'active',
      offers: [expect.objectContaining({ description: 'Something the owner wrote' })]
    });
  });

  it('stores the redemption mode, and leaves the ordering site as it was', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);

    expect(
      await actions.save(await eventFor(rest.id, { ...FIELDS, redemption: 'in-store' }))
    ).toEqual({
      saved: true
    });

    expect(await rowOf(rest.id)).toMatchObject({
      redemption: 'in-store',
      orderingUrl: rest.orderingUrl
    });
  });

  it('refuses a switch to a mode with an online door while there is no ordering site', async () => {
    const rest = await makeRestaurant({ redemption: 'in-store', orderingUrl: null });
    await makeWelcome(rest.id);

    for (const redemption of ['online', 'both']) {
      const result = (await actions.save(
        await eventFor(rest.id, { ...FIELDS, redemption })
      )) as Failure;
      expect(result.status).toBe(400);
      expect(result.data.message).toContain("owner's Settings");
    }
    expect(await rowOf(rest.id)).toMatchObject({ redemption: 'in-store', name: rest.name });
  });

  it('still saves a restaurant already missing its ordering site when the mode stays', async () => {
    const rest = await makeRestaurant({ orderingUrl: null });
    await makeWelcome(rest.id);

    expect(await actions.save(await eventFor(rest.id, FIELDS))).toEqual({ saved: true });
    expect((await rowOf(rest.id)).name).toBe('Testaurant Renamed');
  });

  it('restores the first welcome offer when every offer was retired', async () => {
    // The residual race in retireAutomationTemplate, written as its end state
    // since PGlite is single-connection and cannot run two retires at once.
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id, {}, [
      { description: 'A free starter' },
      { description: 'A free dessert' }
    ]);
    await db
      .update(offerTemplate)
      .set({ retiredAt: new Date() })
      .where(eq(offerTemplate.campaignId, welcome.id));
    expect(await findAutomation(rest.id, 'welcome')).toBeUndefined();

    expect(await actions.save(await eventFor(rest.id, FIELDS))).toEqual({ saved: true });

    const healed = await findAutomation(rest.id, 'welcome');
    expect(healed?.offers.map((o) => o.description)).toEqual(['A free starter']);
  });

  it('leaves a welcome with an active offer exactly as it was', async () => {
    const rest = await makeRestaurant();
    const { campaign: welcome, templates } = await makeWelcome(rest.id, {}, [
      { description: 'A free starter' },
      { description: 'A free dessert' }
    ]);
    await db
      .update(offerTemplate)
      .set({ retiredAt: new Date() })
      .where(eq(offerTemplate.id, templates[0].id));

    await actions.save(await eventFor(rest.id, FIELDS));

    expect((await findAutomation(rest.id, 'welcome'))?.offers.map((o) => o.description)).toEqual([
      'A free dessert'
    ]);
    expect(welcome.id).toBeTruthy();
  });

  it('refuses a missing name or timezone', async () => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);

    expect(
      ((await actions.save(await eventFor(rest.id, { ...FIELDS, name: '' }))) as Failure).status
    ).toBe(400);
    expect(
      ((await actions.save(await eventFor(rest.id, { ...FIELDS, timezone: 'Nowhere' }))) as Failure)
        .status
    ).toBe(400);
  });
});
