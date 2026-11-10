import { error, redirect, type RequestEvent } from '@sveltejs/kit';
import {
  command,
  form,
  getRequestEvent,
  type RemoteCommand,
  type RemoteForm,
  type RemoteFormInput,
  type RemoteFormInvalidField
} from '$app/server';
import { and, asc, eq } from 'drizzle-orm';
import type * as v from 'valibot';
import { routePattern } from '#lib/route-pattern.js';
import { isAdmin, type SessionUser } from './auth';
import { db } from './db';
import { restaurant, restaurantMember, type Restaurant } from './db/schema';

/**
 * Who may reach a route. `authorize` runs in the hook for every request, keyed
 * on the route the request matched, so loads, actions and endpoints are all
 * guarded alike and read the restaurant from `locals` instead of the URL.
 *
 * The hook leaves remote calls alone: the page a call names comes from a
 * header the client sets. So a remote function is built with `ownerForm`,
 * `adminForm` or `adminCommand`, which run their guard before the handler:
 * the guard reads the request through `getRequestEvent()` and re-reads the
 * page's restaurant by membership, exactly as `authorize` reads a URL's. See
 * docs/decisions.md, "A remote function authorizes itself".
 */

type Guarded = Pick<RequestEvent, 'locals' | 'url' | 'params' | 'request'> & {
  route: { id: string | null };
};

/** The area and everything under it, never a lookalike such as `/administrivia`. */
const within = (route: string, area: string) => route === area || route.startsWith(`${area}/`);

/** Who an area admits, and what a signed-in account without the role is told. */
interface Role {
  allowed: (user: SessionUser) => boolean;
  refusal: string;
}

const ADMIN: Role = { allowed: isAdmin, refusal: 'This area is for CustomersFly administrators.' };

const OWNER: Role = {
  allowed: (user) => isAdmin(user) || user.role === 'owner',
  refusal: 'This area is for restaurant owners.'
};

const NOT_FOUND = 'That restaurant was not found.';

export async function authorize(event: Guarded): Promise<void> {
  // The matched route, never `url.pathname`: routing decodes the path, so a
  // percent-encoded `/%61dmin` reaches /admin routes while its raw path does not.
  // Read past the layout groups: which layout a page wears never opens it.
  const route = routePattern(event.route.id);

  if (within(route, '/admin')) {
    signedIn(event, ADMIN);
    if (event.params.id) setRestaurant(event, await restaurantById(event.params.id));
  } else if (within(route, '/dashboard')) {
    const user = signedIn(event, OWNER);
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
    error(404, NOT_FOUND);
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
  if (!event.locals.restaurant) error(404, NOT_FOUND);
  return event.locals.restaurant;
}

/**
 * For a remote form on a `/dashboard/[slug]` page: that restaurant, if the
 * signed-in account is a member (an admin reaches every one), else the 404
 * the page gives. The slug is the page's param, which the call carries.
 */
export async function ownerRestaurant(): Promise<Restaurant> {
  const event = getRequestEvent();
  const user = signedIn(event, OWNER);
  return found(await memberRestaurant(user, event.params.slug ?? ''));
}

/** For a remote form on an `/admin/restaurants/[id]` page: that restaurant, to an admin. */
export async function adminRestaurant(): Promise<Restaurant> {
  const event = getRequestEvent();
  signedIn(event, ADMIN);
  return found(await restaurantById(event.params.id ?? ''));
}

/**
 * For a command, which has no page to send a signed-out caller back to: the
 * admin, or a 401.
 */
function requireAdmin(): SessionUser {
  const { user } = getRequestEvent().locals;
  if (!user) error(401, 'Your session has expired. Reload the page and sign in again.');
  if (!ADMIN.allowed(user)) error(403, ADMIN.refusal);
  return user;
}

type MaybePromise<T> = T | Promise<T>;

/**
 * Kit's `form` with a restaurant guard run before the handler, which gets the
 * restaurant first: `ownerForm(async (rest) => ...)` or
 * `ownerForm(schema, async (rest, data, issue) => ...)`. Kit still validates
 * the posted fields with the schema before anything runs.
 */
interface GuardedForm {
  <Output>(fn: (rest: Restaurant) => MaybePromise<Output>): RemoteForm<void, Output>;
  <Schema extends v.GenericSchema<RemoteFormInput>, Output>(
    schema: Schema,
    fn: (
      rest: Restaurant,
      data: v.InferOutput<Schema>,
      issue: RemoteFormInvalidField<v.InferInput<Schema>>
    ) => MaybePromise<Output>
  ): RemoteForm<v.InferInput<Schema>, Output>;
}

function guardedForm(guard: () => Promise<Restaurant>): GuardedForm {
  return ((schemaOrFn: unknown, maybeFn?: unknown) => {
    if (maybeFn === undefined) {
      const fn = schemaOrFn as (rest: Restaurant) => unknown;
      return form(async () => fn(await guard()));
    }
    const fn = maybeFn as (rest: Restaurant, data: unknown, issue: unknown) => unknown;
    const handler = async (data: unknown, issue: unknown) => fn(await guard(), data, issue);
    return form(schemaOrFn as never, handler as never);
  }) as GuardedForm;
}

/** A remote form on a `/dashboard/[slug]` page: its handler gets `ownerRestaurant()`'s restaurant. */
export const ownerForm: GuardedForm = guardedForm(ownerRestaurant);

/** A remote form on an `/admin/restaurants/[id]` page: its handler gets `adminRestaurant()`'s restaurant. */
export const adminForm: GuardedForm = guardedForm(adminRestaurant);

/** A remote command for an admin alone: signed out is a 401, an owner a 403, before the handler. */
export function adminCommand<Schema extends v.GenericSchema, Output>(
  schema: Schema,
  fn: (arg: v.InferOutput<Schema>) => MaybePromise<Output>
): RemoteCommand<v.InferInput<Schema>, Output> {
  return command(schema, async (arg) => {
    requireAdmin();
    return fn(arg);
  });
}

function found(row: Restaurant | undefined): Restaurant {
  if (!row) error(404, NOT_FOUND);
  return row;
}

/**
 * The signed-in account if `allowed` accepts it. Signed out goes to log in; a
 * signed-in account without the role gets a 403, since a login redirect would loop.
 */
function signedIn(event: Pick<RequestEvent, 'locals' | 'url'>, role: Role): SessionUser {
  const { user } = event.locals;
  if (!user) redirect(302, loginUrlFor(event.url));
  if (!role.allowed(user)) error(403, role.refusal);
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
