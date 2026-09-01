import { describe, expect, it, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { handleGuards } from './hooks.server';

/**
 * The hook is the **only** role guard for the `+server.ts` endpoints and form
 * actions under `/admin` (decisions.md §36) — nothing below it re-checks the
 * role, deliberately. That makes narrowing it the one change that silently
 * opens every admin action to any signed-in account while the whole suite
 * stays green. These tests are the tripwire: they call the guard the way a
 * POST to a form action reaches it, with no layout load anywhere in sight.
 *
 * No database: the guard reads `locals.user` and the pathname, nothing else.
 */

function run(pathname: string, user: unknown) {
  const resolve = vi.fn(async () => new Response('resolved'));
  const event = {
    url: new URL(`https://test.local${pathname}`),
    locals: { user }
  } as unknown as RequestEvent;
  return {
    resolve,
    result: handleGuards({ event, resolve } as Parameters<typeof handleGuards>[0])
  };
}

/** SvelteKit's `error`/`redirect` throw; this reads what they threw. */
async function thrownBy(fn: () => unknown) {
  try {
    await fn();
    return null;
  } catch (e) {
    return e as { status?: number; location?: string };
  }
}

const owner = { id: 'u1', role: 'owner' };
const staff = { id: 'u2', role: 'staff' };
const admin = { id: 'u3', role: 'admin' };
const roleless = { id: 'u4', role: null };

describe('handleGuards: /admin', () => {
  // The path of a form action POST — no page, no layout, just the hook.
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
    // A route added under /admin later inherits this check — that inheritance
    // is the reason the guard lives here and not in a layout.
    expect((await thrownBy(() => run('/admin/some/future/route', owner).result))?.status).toBe(403);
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
