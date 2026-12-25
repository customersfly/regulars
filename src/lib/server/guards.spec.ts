import { describe, expect, it } from 'vitest';
import { asRequest } from '../../tests/support/request.ts';
import { makeMember, makeRestaurant } from '../../tests/support/rows.ts';
import { test } from '../../tests/support/test.ts';
import {
  loginUrl,
  requireAdmin,
  requireRestaurant,
  requireRestaurantById,
  requireUser,
  safeNext,
} from './guards.ts';

describe('requireUser', () => {
  it('sends a signed-out page to sign in, keeping where it was going', async () => {
    const outcome = asRequest({ url: '/dashboard/x?tab=guests&/save' }, requireUser);
    await expect(outcome).rejects.toMatchObject({
      status: 302,
      location: '/login?next=%2Fdashboard%2Fx%3Ftab%3Dguests',
    });
  });

  it('answers a signed-out remote call with a 401', async () => {
    const outcome = asRequest({ url: '/dashboard/x', isRemoteRequest: true }, requireUser);
    await expect(outcome).rejects.toMatchObject({ status: 401 });
  });
});

test('requireAdmin refuses an owner', async ({ owner, admin }) => {
  await expect(asRequest({ user: owner }, requireAdmin)).rejects.toMatchObject({ status: 403 });
  await expect(asRequest({ user: admin }, requireAdmin)).resolves.toEqual(admin);
});

describe('requireRestaurant', () => {
  test('an owner reaches their restaurant and gets 404 for another', async ({ owner }) => {
    const mine = await makeRestaurant();
    const theirs = await makeRestaurant();
    await makeMember(owner, mine);
    const reach = (slug: string) => asRequest({ user: owner }, () => requireRestaurant(slug));
    await expect(reach(mine.slug)).resolves.toMatchObject({ id: mine.id });
    await expect(reach(theirs.slug)).rejects.toMatchObject({ status: 404 });
    await expect(reach('no-such-place')).rejects.toMatchObject({ status: 404 });
  });

  test('an admin reaches every restaurant, by slug or id', async ({ admin }) => {
    const place = await makeRestaurant();
    const as = <T>(fn: () => Promise<T>) => asRequest({ user: admin }, fn);
    await expect(as(() => requireRestaurant(place.slug))).resolves.toMatchObject({ id: place.id });
    await expect(as(() => requireRestaurantById(place.id))).resolves.toMatchObject({
      id: place.id,
    });
  });

  test('the admin console refuses an owner, even of that restaurant', async ({ owner }) => {
    const place = await makeRestaurant();
    await makeMember(owner, place);
    const outcome = asRequest({ user: owner }, () => requireRestaurantById(place.id));
    await expect(outcome).rejects.toMatchObject({ status: 403 });
  });
});

describe('loginUrl', () => {
  it.for([
    ['/', '/login'],
    ['/admin', '/login?next=%2Fadmin'],
    ['/?/signOut', '/login'],
  ])('%s goes to %s', ([from, to]) => {
    expect(loginUrl(new URL(from, 'https://example.com'))).toBe(to);
  });
});

describe('safeNext', () => {
  it.for(['/dashboard/x', '/admin?tab=1'])('keeps %s', (path) => {
    expect(safeNext(path)).toBe(path);
  });

  it.for(['//evil.example', '/\\evil.example', '/\t/evil.example', 'https://evil.example', null])(
    'refuses %s',
    (path) => {
      expect(safeNext(path)).toBeNull();
    },
  );
});
