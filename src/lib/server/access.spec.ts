import { describe, expect, it } from 'vitest';
import { routeEvent, settle } from '../../tests/support/requests';
import { makeMember, makeRestaurant, makeUser } from '../../tests/support/seed';
import { test } from '../../tests/support/test';
import {
  landingPath,
  loginUrlFor,
  restaurantChoicesFor,
  restaurantOf,
  safeRedirect
} from './access';

// `authorize` runs in the hook for every request, actions and endpoints
// included, so these cases are the whole boundary between an owner and
// someone else's guests, and between the public and /admin.

describe('authorize: /admin', () => {
  test('refuses every non-admin role with a 403', async ({ owner }) => {
    const users = [owner, await makeUser({ role: 'staff' }), await makeUser({ role: null })];
    for (const user of users) {
      const outcome = await settle(() => routeEvent('/admin/leads/export', { user }));
      expect(outcome).toMatchObject({ kind: 'error', status: 403 });
    }
  });

  test('sends a signed-out request to log in', async ({ db: _db }) => {
    expect(await settle(() => routeEvent('/admin'))).toMatchObject({
      kind: 'redirect',
      status: 302,
      location: expect.stringContaining('/login')
    });
  });

  test('guards by the route matched, so a percent-encoded path is still /admin', async ({
    db: _db
  }) => {
    // Guards #147: routing decodes the path, so a raw pathname check missed /%61dmin.
    const outcome = await settle(() =>
      routeEvent('/admin/leads/export', { path: '/%61dmin/leads/export' })
    );
    expect(outcome).toMatchObject({ kind: 'redirect', status: 302 });
  });

  // The ids routing really hands over: every page sits in a layout group.
  test.for([
    ['/(site)/admin/leads', '/admin/leads'],
    ['/(site)/(console)/admin', '/admin'],
    ['/(site)/dashboard/[slug]', '/dashboard/oak']
  ] as const)(
    'guards %s, whatever layout group it sits in',
    async ([routeId, path], { db: _db }) => {
      const outcome = await settle(() => routeEvent(routeId, { path }));
      expect(outcome).toMatchObject({ kind: 'redirect', status: 302 });
    }
  );

  test('does not mistake a lookalike route for the admin area', async ({ db: _db }) => {
    await expect(routeEvent('/administrivia')).resolves.toBeDefined();
  });

  test("loads an admin's restaurant by id, and 404s one that does not exist", async ({ admin }) => {
    const rest = await makeRestaurant();

    const event = await routeEvent('/admin/restaurants/[id]/sends', {
      user: admin,
      params: { id: rest.id }
    });
    expect(event.locals.restaurant?.id).toBe(rest.id);

    // A page read reaches its load, whose restaurantOf 404s inside the app...
    const read = await routeEvent('/admin/restaurants/[id]', {
      user: admin,
      params: { id: 'nope' }
    });
    expect(await settle(() => restaurantOf(read))).toMatchObject({ kind: 'error', status: 404 });
    // ...while a post stops in the hook.
    const post = await settle(() =>
      routeEvent('/admin/restaurants/[id]', { user: admin, params: { id: 'nope' }, fields: {} })
    );
    expect(post).toMatchObject({ kind: 'error', status: 404 });
  });
});

describe('authorize: /dashboard', () => {
  test("loads an owner's own restaurant by slug, for a form post too", async ({ owner }) => {
    const rest = await makeRestaurant();
    await makeMember(owner.id, rest.id);

    const event = await routeEvent('/dashboard/[slug]/settings', {
      user: owner,
      params: { slug: rest.slug },
      fields: { orderingUrl: 'https://example.com' }
    });

    expect(event.locals.restaurant?.id).toBe(rest.id);
  });

  test('answers 404 alike for a restaurant that is not theirs and one that does not exist', async ({
    owner
  }) => {
    const theirs = await makeRestaurant();

    for (const slug of [theirs.slug, 'no-such-slug', theirs.id]) {
      const read = await routeEvent('/dashboard/[slug]/qr', { user: owner, params: { slug } });
      expect(read.locals.restaurant, slug).toBeUndefined();
      expect(await settle(() => restaurantOf(read)), slug).toMatchObject({
        kind: 'error',
        status: 404
      });

      const post = await settle(() =>
        routeEvent('/dashboard/[slug]/settings', { user: owner, params: { slug }, fields: {} })
      );
      expect(post, slug).toMatchObject({ kind: 'error', status: 404 });
    }
  });

  test('lets an admin into any restaurant without a membership', async ({ admin }) => {
    const rest = await makeRestaurant();
    const event = await routeEvent('/dashboard/[slug]', {
      user: admin,
      params: { slug: rest.slug }
    });
    expect(event.locals.restaurant?.id).toBe(rest.id);
  });

  test('refuses a staff account even with a membership', async ({ db: _db }) => {
    const rest = await makeRestaurant();
    const staff = await makeUser({ role: 'staff' });
    await makeMember(staff.id, rest.id);

    const outcome = await settle(() =>
      routeEvent('/dashboard/[slug]', { user: staff, params: { slug: rest.slug } })
    );
    expect(outcome).toMatchObject({ kind: 'error', status: 403 });
  });

  test('sends a signed-out visitor to log in, with somewhere to come back to', async ({
    db: _db
  }) => {
    expect(await settle(() => routeEvent('/dashboard'))).toMatchObject({
      kind: 'redirect',
      status: 302,
      location: '/login?redirect=%2Fdashboard'
    });
  });
});

describe('restaurantChoicesFor', () => {
  test('gives an owner exactly their memberships, by name', async ({ owner }) => {
    const zulu = await makeRestaurant({ name: 'Zulu' });
    const alpha = await makeRestaurant({ name: 'Alpha' });
    await makeRestaurant({ name: 'Theirs' });
    await makeMember(owner.id, zulu.id);
    await makeMember(owner.id, alpha.id);

    expect((await restaurantChoicesFor(owner)).map((r) => r.name)).toEqual(['Alpha', 'Zulu']);
  });

  test('gives an admin every restaurant without a single membership', async ({ admin }) => {
    await makeRestaurant({ name: 'Zulu' });
    await makeRestaurant({ name: 'Alpha' });

    const names = (await restaurantChoicesFor(admin)).map((r) => r.name);
    expect(names).toEqual(['Alpha', 'Zulu']);
  });
});

describe('safeRedirect', () => {
  it('passes a same-origin path through, query and hash included', () => {
    expect(safeRedirect('/dashboard/s/campaigns/new?draft=7')).toBe(
      '/dashboard/s/campaigns/new?draft=7'
    );
    expect(safeRedirect('/redeem?code=ABC123#top')).toBe('/redeem?code=ABC123#top');
  });

  it('rejects anything that is not a same-origin path', () => {
    for (const target of [null, undefined, '', 'https://evil.example', 'dashboard']) {
      expect(safeRedirect(target)).toBeNull();
    }
    expect(safeRedirect('//evil.example')).toBeNull();
    expect(safeRedirect('/\\evil.example')).toBeNull();
  });

  it('rejects whitespace the URL parser deletes before resolving', () => {
    for (const target of ['/\t/evil.example', '/\n/evil.example', '/\r/evil.example']) {
      expect(safeRedirect(target)).toBeNull();
    }
    const encoded = new URLSearchParams('redirect=%2F%09%2Fevil.example').get('redirect');
    expect(safeRedirect(encoded)).toBeNull();
  });
});

describe('landingPath and loginUrlFor', () => {
  it('sends each role where it signs in to go', () => {
    expect(landingPath({ role: 'admin' })).toBe('/admin');
    expect(landingPath({ role: 'owner' })).toBe('/dashboard');
    expect(landingPath(undefined)).toBe('/dashboard');
  });

  it('returns to the page, never to a form-action marker', () => {
    expect(loginUrlFor(new URL('https://customersfly.com/'))).toBe('/login');
    expect(loginUrlFor(new URL('https://customersfly.com/admin/restaurants?page=2'))).toBe(
      `/login?redirect=${encodeURIComponent('/admin/restaurants?page=2')}`
    );
    expect(
      loginUrlFor(new URL('https://customersfly.com/dashboard/s/campaigns/new?/addTemplate'))
    ).toBe(`/login?redirect=${encodeURIComponent('/dashboard/s/campaigns/new')}`);
  });
});
