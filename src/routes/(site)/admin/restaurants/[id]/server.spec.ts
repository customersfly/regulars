import { describe, expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { offerTemplate, restaurant, restaurantMember, user } from '#lib/server/db/schema.js';
import { findAutomation } from '#lib/server/automations.js';
import { findRow, type TestDb } from '../../../../../tests/support/db';
import { remote, routeEvent, settle } from '../../../../../tests/support/requests';
import {
  makeAutomation,
  makeMember,
  makeRestaurant,
  makeUser,
  makeWelcome
} from '../../../../../tests/support/seed';
import { test } from '../../../../../tests/support/test';
import { actions } from './+page.server';
import { inviteOwner, removeOwner, togglePause } from './restaurant.remote';
import { retrySend } from './sends/sends.remote';

// The invite's account-creation path (`auth.api.createUser`) is not covered:
// nothing in the suite exercises Better Auth. Everything that decides whether
// to create is.

/** Posts `fields` to the settings form's action as `admin`. */
async function post(
  admin: unknown,
  action: keyof typeof actions,
  id: string,
  fields: Record<string, string>
) {
  const event = await routeEvent('/admin/restaurants/[id]', {
    user: admin,
    params: { id },
    fields
  });
  return settle(() => actions[action](event as unknown as Parameters<typeof actions.save>[0]));
}

/** The page's own remote forms, called as `user` from the restaurant's page. */
const as = (user: unknown, id: string) => ({
  user,
  params: { id },
  path: `/admin/restaurants/${id}`
});

/** What an action or a form that succeeded returned, exactly. */
const returned = (data: unknown) => ({ kind: 'data', status: 200, data });

const membershipsOf = (db: TestDb, userId: string) =>
  db
    .select({ restaurantId: restaurantMember.restaurantId })
    .from(restaurantMember)
    .where(eq(restaurantMember.userId, userId))
    .then((rows) => rows.map((r) => r.restaurantId).sort());

const ownerAccounts = (db: TestDb) => db.select().from(user).where(eq(user.role, 'owner'));

describe('inviting an owner', () => {
  const FIELDS = { name: 'Dana Owner', email: 'dana@owner.test' };
  const invite = (admin: unknown, id: string, fields: Record<string, string> = FIELDS) =>
    remote(inviteOwner, fields, as(admin, id));

  test('gives an existing owner this restaurant without creating a second account', async ({
    db,
    admin,
    email
  }) => {
    const here = await makeRestaurant();
    const elsewhere = await makeRestaurant();
    const owner = await makeUser({ email: 'dana@owner.test' });
    await makeMember(owner.id, elsewhere.id);

    const outcome = await invite(admin, here.id);

    expect(outcome).toEqual(returned({ invited: true, email: 'dana@owner.test', emailSent: true }));
    expect(await membershipsOf(db, owner.id)).toEqual([elsewhere.id, here.id].sort());
    expect(await ownerAccounts(db)).toHaveLength(1);
    expect(email.sendEmail.mock.calls.map((call) => call[0])).toEqual(['dana@owner.test']);
  });

  test('matches the address in any case, and a second invite leaves one membership', async ({
    db,
    admin
  }) => {
    const rest = await makeRestaurant();
    const owner = await makeUser({ email: 'dana@owner.test' });

    await invite(admin, rest.id, { ...FIELDS, email: '  Dana@Owner.TEST ' });
    const again = await invite(admin, rest.id);

    expect(again).toMatchObject({ kind: 'data', data: { invited: true } });
    expect(await membershipsOf(db, owner.id)).toEqual([rest.id]);
    expect(await ownerAccounts(db)).toHaveLength(1);
  });

  // `role` is nullable, so "not an owner" is a branch of its own beside "an admin".
  test.for([
    ['an admin', 'admin'],
    ['an account with no role', null]
  ] as const)('refuses %s, linking and emailing nobody', async ([, role], { db, admin, email }) => {
    const rest = await makeRestaurant();
    const other = await makeUser({ email: 'dana@owner.test', role });

    const outcome = await invite(admin, rest.id);

    expect(outcome).toEqual({
      kind: 'invalid',
      issues: [{ path: [], message: expect.any(String) }]
    });
    expect(await membershipsOf(db, other.id)).toEqual([]);
    expect(email.sendEmail).not.toHaveBeenCalled();
  });

  test('reports the owner as linked when only the invite email failed', async ({
    admin,
    email
  }) => {
    const rest = await makeRestaurant();
    await makeUser({ email: 'dana@owner.test' });
    email.sendEmail.mockResolvedValue({ ok: false, error: 'nope' });

    const outcome = await invite(admin, rest.id);

    expect(outcome).toMatchObject({ kind: 'data', data: { invited: true, emailSent: false } });
  });

  // On the field it is about, so the dialog shows it beside that field.
  test.for([
    ['an address that is not one', { ...FIELDS, email: 'dana at owner dot test' }, 'email'],
    ['a missing name', { ...FIELDS, name: '   ' }, 'name']
  ] as const)('fails on %s, beside that field', async ([, fields, field], { admin, email }) => {
    const rest = await makeRestaurant();

    const outcome = await invite(admin, rest.id, fields);

    expect(outcome).toEqual({
      kind: 'invalid',
      issues: [{ path: [field], message: expect.any(String) }]
    });
    expect(email.sendEmail).not.toHaveBeenCalled();
  });
});

describe('removing an owner', () => {
  const remove = (admin: unknown, id: string, userId: string) =>
    remote(removeOwner, { userId }, as(admin, id));

  test('deletes one membership, leaving the account, its other restaurants and the other owners', async ({
    db,
    admin
  }) => {
    const here = await makeRestaurant();
    const elsewhere = await makeRestaurant();
    const going = await makeUser();
    const staying = await makeUser();
    await makeMember(going.id, here.id);
    await makeMember(going.id, elsewhere.id);
    await makeMember(staying.id, here.id);

    const outcome = await remove(admin, here.id, going.id);

    expect(outcome).toEqual(returned({ removed: true, email: going.email }));
    expect(await membershipsOf(db, going.id)).toEqual([elsewhere.id]);
    expect(await membershipsOf(db, staying.id)).toEqual([here.id]);
    expect((await findRow(user, going.id)).id).toBe(going.id);
  });

  test('treats an owner already removed as done rather than failed', async ({ admin, owner }) => {
    const rest = await makeRestaurant();

    expect(await remove(admin, rest.id, owner.id)).toEqual(returned({ removed: true }));
  });

  test('refuses a member that is not an owner', async ({ db, admin }) => {
    const rest = await makeRestaurant();
    const other = await makeUser({ role: 'admin' });
    await makeMember(other.id, rest.id);

    const outcome = await remove(admin, rest.id, other.id);

    expect(outcome).toEqual({
      kind: 'invalid',
      issues: [{ path: [], message: expect.any(String) }]
    });
    expect(await membershipsOf(db, other.id)).toEqual([rest.id]);
  });
});

describe('pausing', () => {
  test('pauses a sending restaurant, and the same form resumes it', async ({ admin }) => {
    const rest = await makeRestaurant();

    expect(await remote(togglePause, { paused: 'true' }, as(admin, rest.id))).toEqual(
      returned({ paused: true })
    );
    expect((await findRow(restaurant, rest.id)).pausedAt).not.toBeNull();

    expect(await remote(togglePause, { paused: 'false' }, as(admin, rest.id))).toEqual(
      returned({ paused: false })
    );
    expect((await findRow(restaurant, rest.id)).pausedAt).toBeNull();
  });

  // A stale tab still offers "Pause sending" after another paused it.
  test('keeps a paused restaurant paused, from the same instant, when asked again', async ({
    admin
  }) => {
    const pausedAt = new Date('2026-01-05T12:00:00Z');
    const rest = await makeRestaurant({ pausedAt });

    expect(await remote(togglePause, { paused: 'true' }, as(admin, rest.id))).toEqual(
      returned({ paused: true })
    );
    expect((await findRow(restaurant, rest.id)).pausedAt).toEqual(pausedAt);
  });
});

describe('retrying a failed send', () => {
  // The id is the form's; the restaurant is the page's, so an id from
  // elsewhere matches nothing and is refused as no longer failed.
  test('refuses a message this restaurant does not have, as a whole', async ({ admin }) => {
    const rest = await makeRestaurant();

    const outcome = await remote(retrySend, { id: crypto.randomUUID() }, as(admin, rest.id));

    expect(outcome).toEqual({
      kind: 'invalid',
      issues: [{ path: [], message: expect.any(String) }]
    });
  });
});

// The hook leaves remote calls alone, so every form checks for itself.
describe('the forms on these pages', () => {
  type Call = (request: ReturnType<typeof as>) => ReturnType<typeof remote>;
  const FORMS: [string, Call][] = [
    ['pausing', (request) => remote(togglePause, { paused: 'true' }, request)],
    ['inviting', (request) => remote(inviteOwner, { name: 'Dana', email: 'd@o.test' }, request)],
    ['removing', (request) => remote(removeOwner, { userId: crypto.randomUUID() }, request)],
    ['retrying', (request) => remote(retrySend, { id: crypto.randomUUID() }, request)]
  ];

  test.for(FORMS)('send a signed-out admin to log in before %s', async ([, call], { db: _db }) => {
    const rest = await makeRestaurant();

    expect(await call(as(undefined, rest.id))).toEqual({
      kind: 'redirect',
      status: 302,
      location: `/login?redirect=${encodeURIComponent(`/admin/restaurants/${rest.id}`)}`
    });
    expect((await findRow(restaurant, rest.id)).pausedAt).toBeNull();
  });

  test.for(FORMS)('refuse an owner %s', async ([, call], { owner }) => {
    const rest = await makeRestaurant();
    await makeMember(owner.id, rest.id);

    expect(await call(as(owner, rest.id))).toMatchObject({ kind: 'error', status: 403 });
    expect((await findRow(restaurant, rest.id)).pausedAt).toBeNull();
  });
});

describe('saving the admin settings', () => {
  // The provisioning facts, the only fields the settings form carries.
  const FIELDS = {
    name: 'Testaurant Renamed',
    redemption: 'online',
    timezone: 'America/New_York',
    address: '12 Leonard St, Belmont, MA',
    googleReviewUrl: 'https://g.page/r/renamed/review'
  };
  const save = (admin: unknown, id: string, fields: Record<string, string> = FIELDS) =>
    post(admin, 'save', id, fields);

  test('saves the provisioning facts, the redemption mode among them', async ({ admin }) => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);

    const outcome = await save(admin, rest.id, { ...FIELDS, redemption: 'in-store' });

    expect(outcome).toEqual(returned({ saved: true }));
    expect(await findRow(restaurant, rest.id)).toMatchObject({
      name: 'Testaurant Renamed',
      redemption: 'in-store',
      address: '12 Leonard St, Belmont, MA',
      googleReviewUrl: 'https://g.page/r/renamed/review',
      // The ordering site is the owner's, whatever the mode becomes.
      orderingUrl: rest.orderingUrl
    });
  });

  test('never touches what the owner edits, even when it is posted', async ({ admin }) => {
    const rest = await makeRestaurant({
      contactEmail: 'hello@test.local',
      logoKey: 'logo-old.png'
    });
    await makeWelcome(rest.id, {}, [{ description: 'A free starter', promoCode: 'START' }]);

    await save(admin, rest.id, {
      ...FIELDS,
      orderingUrl: 'https://evil.test',
      contactEmail: 'x@evil.test',
      offerDescription: 'Hijacked',
      welcomePromoCode: 'HIJACK',
      slug: 'smuggled'
    });

    expect(await findRow(restaurant, rest.id)).toMatchObject({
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

  // Regression, a4c7b3e5: a routine save must not start texting the guests of a
  // restaurant provisioned before birthday offers existed.
  test('fills in a missing birthday campaign as a draft, from the stored welcome text', async ({
    admin
  }) => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id, {}, [{ description: 'A free tiramisù on your next visit' }]);

    await save(admin, rest.id);

    expect(await findAutomation(rest.id, 'birthday')).toMatchObject({
      status: 'draft',
      offers: [expect.objectContaining({ description: 'A free tiramisù on your next visit' })]
    });
  });

  test('leaves an existing birthday campaign alone, wording and switch both', async ({ admin }) => {
    const rest = await makeRestaurant();
    await makeWelcome(rest.id);
    await makeAutomation(rest.id, 'birthday', {}, [{ description: 'Something the owner wrote' }]);

    await save(admin, rest.id);

    expect(await findAutomation(rest.id, 'birthday')).toMatchObject({
      status: 'active',
      offers: [expect.objectContaining({ description: 'Something the owner wrote' })]
    });
  });

  // Regression, b087f891: the residual race in retireAutomationTemplate, written
  // as its end state, since PGlite is single-connection and cannot run two retires at once.
  test('restores the first welcome offer when every offer was retired', async ({ db, admin }) => {
    const rest = await makeRestaurant();
    const { campaign: welcome } = await makeWelcome(rest.id, {}, [
      { description: 'A free starter' },
      { description: 'A free dessert' }
    ]);
    await db
      .update(offerTemplate)
      .set({ retiredAt: new Date() })
      .where(eq(offerTemplate.campaignId, welcome.id));

    const outcome = await save(admin, rest.id);

    expect(outcome).toEqual(returned({ saved: true }));
    expect((await findAutomation(rest.id, 'welcome'))?.offers.map((o) => o.description)).toEqual([
      'A free starter'
    ]);
  });

  test('refuses a switch to a mode with an online door while there is no ordering site', async ({
    admin
  }) => {
    const rest = await makeRestaurant({ redemption: 'in-store', orderingUrl: null });
    await makeWelcome(rest.id);

    const outcome = await save(admin, rest.id, { ...FIELDS, redemption: 'both' });

    expect(outcome).toMatchObject({ kind: 'fail', status: 400 });
    expect(await findRow(restaurant, rest.id)).toMatchObject({
      redemption: 'in-store',
      name: rest.name
    });
  });

  test('lets the switch through on a phone for orders alone', async ({ admin }) => {
    const rest = await makeRestaurant({
      redemption: 'in-store',
      orderingUrl: null,
      orderingPhone: '+16175550142'
    });
    await makeWelcome(rest.id);

    expect(await save(admin, rest.id, { ...FIELDS, redemption: 'both' })).toEqual(
      returned({ saved: true })
    );
    expect((await findRow(restaurant, rest.id)).redemption).toBe('both');
  });

  test('re-checks the way to order as the switch lands, not as the page loaded', async ({
    admin,
    db
  }) => {
    const rest = await makeRestaurant({
      redemption: 'in-store',
      orderingUrl: null,
      orderingPhone: '+16175550142'
    });
    await makeWelcome(rest.id);
    const event = await routeEvent('/admin/restaurants/[id]', {
      user: admin,
      params: { id: rest.id },
      fields: { ...FIELDS, redemption: 'both' }
    });
    // The owner clears the phone between this page's load and its save.
    await db.update(restaurant).set({ orderingPhone: null }).where(eq(restaurant.id, rest.id));

    const outcome = await settle(() =>
      actions.save(event as unknown as Parameters<typeof actions.save>[0])
    );

    expect(outcome).toMatchObject({ kind: 'fail', status: 400 });
    expect((await findRow(restaurant, rest.id)).redemption).toBe('in-store');
  });

  test('still saves a restaurant already missing its ordering site when the mode stays', async ({
    admin
  }) => {
    const rest = await makeRestaurant({ orderingUrl: null });
    await makeWelcome(rest.id);

    expect(await save(admin, rest.id)).toEqual(returned({ saved: true }));
    expect((await findRow(restaurant, rest.id)).name).toBe('Testaurant Renamed');
  });
});
