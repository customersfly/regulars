import { error, redirect, type RequestEvent } from '@sveltejs/kit';
import { and, asc, eq } from 'drizzle-orm';
import { isAdmin, type SessionUser } from './auth';
import { db } from './db';
import { restaurant, restaurantMember, type Restaurant } from './db/schema';

/**
 * Who may reach a route. `authorize` runs in the hook for every request, keyed
 * on the route the request matched, so loads, actions and endpoints are all
 * guarded alike and read the restaurant from `locals` instead of the URL.
 */

type Guarded = Pick<RequestEvent, 'locals' | 'url' | 'params' | 'request'> & {
  route: { id: string | null };
};

/** The area and everything under it, never a lookalike such as `/administrivia`. */
const within = (routeId: string, area: string) =>
  routeId === area || routeId.startsWith(`${area}/`);

export async function authorize(event: Guarded): Promise<void> {
  // The matched route, never `url.pathname`: routing decodes the path, so a
  // percent-encoded `/%61dmin` reaches /admin routes while its raw path does not.
  const routeId = event.route.id ?? '';

  if (within(routeId, '/admin')) {
    signedIn(event, isAdmin, 'This area is for CustomersFly administrators.');
    if (event.params.id) setRestaurant(event, await restaurantById(event.params.id));
  } else if (within(routeId, '/dashboard')) {
    const user = signedIn(
      event,
      (u) => isAdmin(u) || u.role === 'owner',
      'This area is for restaurant owners.'
    );
    if (event.params.slug) setRestaurant(event, await memberRestaurant(user, event.params.slug));
  }
}

/**
 * A missing restaurant (or one that is not theirs) stops a post or an endpoint
 * here. A page read goes on to `restaurantOf` in its load, which throws the same
 * 404 inside the app, so it renders `+error.svelte` rather than the bare
 * `src/error.html` a hook error gets. Every load and endpoint under those routes
 * calls `restaurantOf` (`meta.spec.ts` checks).
 */
function setRestaurant(event: Guarded, found: Restaurant | undefined) {
  if (found) event.locals.restaurant = found;
  else if (event.request.method !== 'GET' && event.request.method !== 'HEAD') {
    error(404, 'That restaurant was not found.');
  }
}

/**
 * The route's restaurant, as `authorize` loaded it. Only routes with an `[id]`
 * under /admin or a `[slug]` under /dashboard have one.
 */
export function restaurantOf(event: Pick<RequestEvent, 'locals' | 'params'>): Restaurant {
  // Read the param a load depends on: SvelteKit tracks params, not locals, and
  // would otherwise reuse this data when another restaurant opens on the same route.
  void (event.params.id ?? event.params.slug);
  if (!event.locals.restaurant) error(404, 'That restaurant was not found.');
  return event.locals.restaurant;
}

/**
 * The signed-in account if `allowed` accepts it. Signed out goes to log in; a
 * signed-in account without the role gets a 403, since a login redirect would loop.
 */
function signedIn(
  event: Guarded,
  allowed: (user: SessionUser) => boolean,
  refusal: string
): SessionUser {
  const { user } = event.locals;
  if (!user) redirect(302, loginUrlFor(event.url));
  if (!allowed(user)) error(403, refusal);
  return user;
}

async function restaurantById(id: string): Promise<Restaurant | undefined> {
  const [row] = await db.select().from(restaurant).where(eq(restaurant.id, id)).limit(1);
  return row;
}

/** For an owner the membership is the authorization; an admin reaches every restaurant. */
async function memberRestaurant(user: SessionUser, slug: string): Promise<Restaurant | undefined> {
  const [row] = isAdmin(user)
    ? await db.select().from(restaurant).where(eq(restaurant.slug, slug)).limit(1)
    : await db
        .select({ rest: restaurant })
        .from(restaurantMember)
        .innerJoin(restaurant, eq(restaurant.id, restaurantMember.restaurantId))
        .where(and(eq(restaurantMember.userId, user.id), eq(restaurant.slug, slug)))
        .limit(1)
        .then((rows) => rows.map((r) => r.rest));
  // Undefined, and so the same 404, whether it does not exist or is not theirs.
  return row;
}

/** The restaurants an account reaches on the owner surface, by name: all of them for an admin. */
export function restaurantChoicesFor(account: { id: string; role?: string | null }) {
  const columns = {
    id: restaurant.id,
    name: restaurant.name,
    slug: restaurant.slug,
    logoKey: restaurant.logoKey,
    pausedAt: restaurant.pausedAt,
    isDemo: restaurant.isDemo
  };
  if (isAdmin(account)) {
    return db.select(columns).from(restaurant).orderBy(asc(restaurant.name));
  }
  return db
    .select(columns)
    .from(restaurantMember)
    .innerJoin(restaurant, eq(restaurant.id, restaurantMember.restaurantId))
    .where(eq(restaurantMember.userId, account.id))
    .orderBy(asc(restaurant.name));
}

// A throwaway base for parsing candidate targets; only its origin matters.
const PARSE_BASE = new URL('https://safe-redirect.invalid');

/**
 * A `?redirect=` value if it is a same-origin path, else null. The prefix checks
 * are not enough alone: the URL parser strips tabs and newlines first, so
 * "/\t/evil.example" resolves as "//evil.example". The parser has the final say.
 */
export function safeRedirect(target: string | null | undefined): string | null {
  if (!target || !target.startsWith('/')) return null;
  if (target.startsWith('//') || target.startsWith('/\\')) return null;
  try {
    return new URL(target, PARSE_BASE).origin === PARSE_BASE.origin ? target : null;
  } catch {
    return null;
  }
}

/** Where to go after signing in. `/dashboard` works out which restaurant. */
export function landingPath(user: { role?: string | null } | undefined): string {
  return isAdmin(user) ? '/admin' : '/dashboard';
}

/**
 * The login URL that returns to `target`. Form-action markers (`?/redeem`) are
 * dropped, so a POST to an action returns to its page, not to the marker as a query.
 */
export function loginUrlFor(target: URL): string {
  const params = new URLSearchParams(target.search);
  for (const key of [...params.keys()]) {
    if (key.startsWith('/')) params.delete(key);
  }
  const search = params.toString();
  const path = search ? `${target.pathname}?${search}` : target.pathname;
  return path === '/' ? '/login' : `/login?redirect=${encodeURIComponent(path)}`;
}
