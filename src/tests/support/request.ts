import type { Cookies, RequestEvent } from '@sveltejs/kit';
// @ts-expect-error: Kit's own request store, which `getRequestEvent` reads; not in its public types
import { with_request_store } from '@sveltejs/kit/internal/server';
import type { SessionUser } from '#lib/server/auth.js';

/**
 * Runs server code as if inside a request, through Kit's real request store, so `$app/server`
 * needs no double: `getRequestEvent()` in the code under test returns the event built here.
 */

export interface EventInit {
  user?: SessionUser | null;
  /** Path and query on the test origin, e.g. '/dashboard/x?tab=1'. */
  url?: string;
  method?: string;
  /** A form or JSON body; a plain object is sent as JSON. */
  body?: BodyInit | Record<string, unknown>;
  headers?: Record<string, string>;
  params?: Record<string, string>;
  routeId?: string | null;
  isRemoteRequest?: boolean;
  ip?: string;
}

export interface TestEvent extends RequestEvent {
  /** The cookies the code under test set, by name. */
  cookieJar: Map<string, string>;
}

export function fakeEvent(init: EventInit = {}): TestEvent {
  const url = new URL(init.url ?? '/', 'http://localhost:5173');
  const json = init.body && Object.getPrototypeOf(init.body) === Object.prototype;
  const request = new Request(url, {
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    headers: { ...(json ? { 'content-type': 'application/json' } : {}), ...init.headers },
    body: json ? JSON.stringify(init.body) : (init.body as BodyInit | undefined),
  });
  const cookieJar = new Map<string, string>();
  const event = {
    url,
    request,
    params: init.params ?? {},
    route: { id: init.routeId ?? null },
    locals: { user: init.user ?? null },
    cookies: cookies(cookieJar),
    cookieJar,
    isRemoteRequest: init.isRemoteRequest ?? false,
    isDataRequest: false,
    isSubRequest: false,
    platform: undefined,
    fetch,
    getClientAddress: () => init.ip ?? '203.0.113.1',
    setHeaders: () => {},
  };
  return event as unknown as TestEvent;
}

const runInStore: <T>(store: { event: RequestEvent; state: object }, fn: () => T) => T =
  with_request_store;

/** Runs `fn` inside `event` (or a fresh one built from it), as a load or a remote function would. */
export async function asRequest<T>(
  event: TestEvent | EventInit,
  fn: () => T | Promise<T>,
): Promise<T> {
  const inside = 'cookieJar' in event ? event : fakeEvent(event);
  // `remote` is the request's query cache, so a remote `query` can be called in a spec too.
  return runInStore({ event: inside, state: { remote: {} } }, fn);
}

function cookies(jar: Map<string, string>): Cookies {
  return {
    get: (name) => jar.get(name),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name, value) => void jar.set(name, value),
    delete: (name) => void jar.delete(name),
    serialize: (name, value) => `${name}=${value}`,
    parse: () => {
      throw new Error('cookies.parse is not in the test double.');
    },
  };
}
