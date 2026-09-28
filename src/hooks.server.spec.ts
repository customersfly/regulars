import { describe, expect, vi } from 'vitest';
import { makeMember, makeRestaurant } from './tests/support/seed';
import { routeEvent, settle } from './tests/support/requests';
import { test } from './tests/support/test';
import { handleGuards } from './hooks.server';

// The hook's guard, the second half of `handle` after the session is
// resolved, runs `authorize` on the route routing matched. access.spec proves
// what `authorize` decides; this proves a request is put to it before any page
// runs. (`handle` itself is a `sequence`, which needs SvelteKit's request store
// and so cannot run outside the server.) See docs/decisions.md, "Authorization
// keys on the matched route".

type HandleInput = Parameters<typeof handleGuards>[0];

/**
 * The event routing hands the hook: matched to `routeId`, from a browser with
 * no session cookie, and `locals` holding only `user`. `routeEvent` authorizes
 * as it builds, so the event is built for an admin, who passes every route,
 * and then handed to whoever this request is from.
 */
async function matched(
  admin: App.Locals['user'],
  routeId: string,
  request: { path?: string; params?: Record<string, string>; user?: App.Locals['user'] } = {}
) {
  const event = await routeEvent(routeId, { ...request, user: admin });
  event.locals = { user: request.user };
  return event;
}

/** Runs the hook with a page behind it, and whether the request reached that page. */
async function throughHook(event: Awaited<ReturnType<typeof matched>>) {
  const resolve = vi.fn(async () => new Response('the page'));
  const outcome = await settle(() => handleGuards({ event, resolve } as unknown as HandleInput));
  return { outcome, reached: resolve.mock.calls.length > 0 };
}

describe('the server hook’s guard', () => {
  test('refuses /%61dmin, which routing matches to /admin, before the page runs', async ({
    admin,
    owner
  }) => {
    // The raw path is not /admin; only the matched route says it is.
    const signedOut = await throughHook(await matched(admin, '/admin', { path: '/%61dmin' }));
    expect(signedOut.outcome).toMatchObject({
      kind: 'redirect',
      status: 302,
      location: expect.stringMatching(/^\/login\?redirect=/)
    });
    expect(signedOut.reached).toBe(false);

    const asOwner = await throughHook(
      await matched(admin, '/admin', { path: '/%61dmin', user: owner })
    );
    expect(asOwner.outcome).toMatchObject({ kind: 'error', status: 403 });
    expect(asOwner.reached).toBe(false);
  });

  test('refuses a signed-out request for a restaurant’s dashboard', async ({ admin, owner }) => {
    const rest = await makeRestaurant();
    await makeMember(owner.id, rest.id);

    const { outcome, reached } = await throughHook(
      await matched(admin, '/dashboard/[slug]', { params: { slug: rest.slug } })
    );

    expect(outcome).toMatchObject({ kind: 'redirect', status: 302 });
    expect((outcome as { location: string }).location).toMatch(/^\/login/);
    expect(reached).toBe(false);
  });

  test('passes a guest route through to the page untouched', async ({ admin }) => {
    const rest = await makeRestaurant();

    const { outcome, reached } = await throughHook(
      await matched(admin, '/[slug]/vip', { params: { slug: rest.slug } })
    );

    expect(outcome).toMatchObject({ kind: 'response', status: 200 });
    expect(reached).toBe(true);
  });
});
