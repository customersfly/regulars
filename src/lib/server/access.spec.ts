import { beforeEach, describe, expect, it } from 'vitest';
import { resetDb } from '../../tests/support/db';
import { routeEvent } from '../../tests/support/requests';
import { makeMember, makeRestaurant, makeUser } from '../../tests/support/seed';
import { thrownBy } from '../../tests/support/thrown';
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

const owner = () => makeUser();
const admin = () => makeUser({ role: 'admin' });

describe('authorize: /admin', () => {
  beforeEach(resetDb);

  it('refuses every non-admin role with a 403', async () => {
    const users = [
      await owner(),
      await makeUser({ role: 'staff' }),
      await makeUser({ role: null })
    ];
    for (const user of users) {
      const thrown = await thrownBy(() => routeEvent('/admin/leads/export', { user }));
      expect(thrown?.status).toBe(403);
    }
  });

  it('sends a signed-out request to log in', async () => {
    const thrown = await thrownBy(() => routeEvent('/admin'));
    expect(thrown?.status).toBe(302);
    expect(thrown?.location).toContain('/login');
  });

  it('guards by the route matched, so a percent-encoded path is still /admin', async () => {
    const thrown = await thrownBy(() =>
      routeEvent('/admin/leads/export', { path: '/%61dmin/leads/export' })
    );
    expect(thrown?.status).toBe(302);
  });

  it('does not mistake a lookalike route for the admin area', async () => {
    await expect(routeEvent('/administrivia')).resolves.toBeDefined();
  });

  it("loads an admin's restaurant by id, and 404s one that does not exist", async () => {
    const rest = await makeRestaurant();
    const user = await admin();

    const event = await routeEvent('/admin/restaurants/[id]/sends', {
      user,
      params: { id: rest.id }
    });
    expect(event.locals.restaurant?.id).toBe(rest.id);

    // A page read reaches its load, whose restaurantOf 404s inside the app...
    const read = await routeEvent('/admin/restaurants/[id]', { user, params: { id: 'nope' } });
    expect((await thrownBy(() => restaurantOf(read)))?.status).toBe(404);
    // ...while a post stops in the hook.
    const post = await thrownBy(() =>
      routeEvent('/admin/restaurants/[id]', { user, params: { id: 'nope' }, fields: {} })
    );
    expect(post?.status).toBe(404);
  });
});

describe('authorize: /dashboard', () => {
  beforeEach(resetDb);

  it("loads an owner's own restaurant by slug, for a form post too", async () => {
    const rest = await makeRestaurant();
    const user = await owner();
    await makeMember(user.id, rest.id);

    const event = await routeEvent('/dashboard/[slug]/settings', {
      user,
      params: { slug: rest.slug },
      fields: { orderingUrl: 'https://example.com' }
    });

    expect(event.locals.restaurant?.id).toBe(rest.id);
  });

  it('answers 404 alike for a restaurant that is not theirs and one that does not exist', async () => {
    const theirs = await makeRestaurant();
    const user = await owner();

    for (const slug of [theirs.slug, 'no-such-slug', theirs.id]) {
      const read = await routeEvent('/dashboard/[slug]/qr', { user, params: { slug } });
      expect(read.locals.restaurant, slug).toBeUndefined();
      expect((await thrownBy(() => restaurantOf(read)))?.status, slug).toBe(404);

      const post = await thrownBy(() =>
        routeEvent('/dashboard/[slug]/settings', { user, params: { slug }, fields: {} })
      );
      expect(post?.status, slug).toBe(404);
    }
  });

  it('lets an admin into any restaurant without a membership', async () => {
    const rest = await makeRestaurant();
    const event = await routeEvent('/dashboard/[slug]', {
      user: await admin(),
      params: { slug: rest.slug }
    });
    expect(event.locals.restaurant?.id).toBe(rest.id);
  });

  it('refuses a staff account even with a membership', async () => {
    const rest = await makeRestaurant();
    const staff = await makeUser({ role: 'staff' });
    await makeMember(staff.id, rest.id);

    const thrown = await thrownBy(() =>
      routeEvent('/dashboard/[slug]', { user: staff, params: { slug: rest.slug } })
    );
    expect(thrown?.status).toBe(403);
  });

  it('sends a signed-out visitor to log in, with somewhere to come back to', async () => {
    const thrown = await thrownBy(() => routeEvent('/dashboard'));
    expect(thrown?.status).toBe(302);
    expect(thrown?.location).toBe('/login?redirect=%2Fdashboard');
  });
});

describe('restaurantChoicesFor', () => {
  beforeEach(resetDb);

  it('gives an owner exactly their memberships, by name', async () => {
    const user = await owner();
    const zulu = await makeRestaurant({ name: 'Zulu' });
    const alpha = await makeRestaurant({ name: 'Alpha' });
    await makeRestaurant({ name: 'Theirs' });
    await makeMember(user.id, zulu.id);
    await makeMember(user.id, alpha.id);

    expect((await restaurantChoicesFor(user)).map((r) => r.name)).toEqual(['Alpha', 'Zulu']);
  });

  it('gives an admin every restaurant without a single membership', async () => {
    await makeRestaurant({ name: 'Zulu' });
    await makeRestaurant({ name: 'Alpha' });

    const names = (await restaurantChoicesFor(await admin())).map((r) => r.name);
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
