import { describe, expect, it, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { handleGuards } from './hooks.server';
import { thrownBy } from './tests/support/thrown';

// The hook is the only role guard for the endpoints and form actions under
// `/admin`; nothing below it re-checks the role. These tests call it the way a
// POST to a form action reaches it, with no layout load.

/** `routeId` is the route the path matched; the guard reads it, not the raw URL. */
function run(
  pathname: string,
  user: unknown,
  routeId = new URL(`https://test.local${pathname}`).pathname
) {
  const resolve = vi.fn(async () => new Response('resolved'));
  const event = {
    url: new URL(`https://test.local${pathname}`),
    route: { id: routeId },
    locals: { user }
  } as unknown as RequestEvent;
  return {
    resolve,
    result: handleGuards({ event, resolve } as Parameters<typeof handleGuards>[0])
  };
}

const owner = { id: 'u1', role: 'owner' };
const staff = { id: 'u2', role: 'staff' };
const admin = { id: 'u3', role: 'admin' };
const roleless = { id: 'u4', role: null };

describe('handleGuards: /admin', () => {
  const ACTION = '/admin/restaurants/some-id?/removeOwner';

  it('refuses every non-admin role with a 403, actions included', async () => {
    for (const user of [owner, staff, roleless]) {
      const { resolve, result } = run(ACTION, user);
      expect((await thrownBy(() => result))?.status).toBe(403);
      expect(resolve).not.toHaveBeenCalled();
    }
  });

  it('sends a signed-out request to the login page', async () => {
    const { resolve, result } = run('/admin', undefined);
    const thrown = await thrownBy(() => result);
    expect(thrown?.status).toBe(302);
    expect(thrown?.location).toContain('/login');
    expect(resolve).not.toHaveBeenCalled();
  });

  it('resolves for an admin', async () => {
    const { resolve, result } = run(ACTION, admin);
    await result;
    expect(resolve).toHaveBeenCalledOnce();
  });

  it('guards the prefix, not the literal path', async () => {
    expect((await thrownBy(() => run('/admin/some/future/route', owner).result))?.status).toBe(403);
  });

  it('guards a percent-encoded path by the route it matched', async () => {
    const { resolve, result } = run('/%61dmin/leads/export', undefined, '/admin/leads/export');
    expect((await thrownBy(() => result))?.status).toBe(302);
    expect(resolve).not.toHaveBeenCalled();
  });

  it('does not mistake a lookalike prefix for the admin area', async () => {
    const { resolve, result } = run('/administrivia', owner);
    await result;
    expect(resolve).toHaveBeenCalledOnce();
  });
});

describe('handleGuards: /dashboard', () => {
  it('admits owners and admins alike', async () => {
    for (const user of [owner, admin]) {
      const { resolve, result } = run('/dashboard/some-slug/settings', user);
      await result;
      expect(resolve).toHaveBeenCalledOnce();
    }
  });

  it('refuses the staff login with a 403', async () => {
    expect((await thrownBy(() => run('/dashboard/some-slug', staff).result))?.status).toBe(403);
  });

  it('sends a signed-out request to the login page', async () => {
    const thrown = await thrownBy(() => run('/dashboard', undefined).result);
    expect(thrown?.status).toBe(302);
    expect(thrown?.location).toContain('/login');
  });
});
