import {
  isActionFailure,
  isHttpError,
  isRedirect,
  isValidationError,
  type Cookies,
  type RequestEvent
} from '@sveltejs/kit';
import type { RemoteCommand, RemoteForm, RemoteFormInput, RemoteQueryFunction } from '$app/server';
import { withEvent } from './app-server';

type Fields = Record<string, string | File>;

/** `fields` as the body of a posted form. */
export function formOf(fields: Fields = {}): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return form;
}

/** The address every event comes from unless a spec says otherwise. */
export const CLIENT_IP = '203.0.113.9';

/** The host every event is served from unless a spec says otherwise. */
const ORIGIN = 'https://test.local';

interface RouteRequest {
  user?: unknown;
  params?: Record<string, string>;
  /** The path requested; defaults to the route id with its params filled in. */
  path?: string;
  /** A posted form; omitted for a GET. */
  fields?: Fields;
  /** Any other method, for an endpoint; `fields` already implies POST. */
  method?: string;
  headers?: Record<string, string>;
  /** A raw body, for a webhook or a JSON endpoint. */
  body?: string;
  ip?: string;
  /** The cookies the request carries, by name. */
  cookies?: Record<string, string>;
}

/**
 * An event for `routeId` as the hook hands it on: authorized, with
 * `locals.restaurant` loaded. Throws exactly what the hook would. Guest routes
 * pass `authorize` untouched, so this builds their events too. The id is
 * written without its layout group, which `authorize` reads past.
 */
export async function routeEvent(routeId: string, request: RouteRequest = {}) {
  const { authorize } = await import('#lib/server/access.js');
  const params = request.params ?? {};
  const path =
    request.path ?? routeId.replace(/\[(\w+)\]/g, (_, name: string) => params[name] ?? name);
  const method = request.method ?? (request.fields || request.body ? 'POST' : 'GET');
  const body = request.fields ? formOf(request.fields) : request.body;
  const event = eventAt(`${ORIGIN}${path}`, { method, body, headers: request.headers }, routeId, {
    ...request,
    params
  });
  await authorize(event);
  return event;
}

/** What every event has, for a request to `url` from `request.ip` as `request.user`. */
function eventAt<Id extends string | null>(
  url: string,
  init: RequestInit,
  routeId: Id,
  request: Pick<RouteRequest, 'user' | 'params' | 'cookies' | 'ip'>
) {
  return {
    url: new URL(url),
    request: new Request(url, init),
    params: request.params ?? {},
    route: { id: routeId },
    locals: { user: request.user } as App.Locals,
    cookies: cookieJar(request.cookies),
    getClientAddress: () => request.ip ?? CLIENT_IP
  };
}

/** A cookie jar holding `cookies`, by name; `set` and `delete` change it. */
function cookieJar(cookies: Record<string, string> = {}): Cookies {
  const jar = new Map(Object.entries(cookies));
  return {
    get: (name: string) => jar.get(name),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
    serialize: (name: string, value: string) => `${name}=${value}`
  } as Cookies;
}

interface RemoteRequest extends Pick<
  RouteRequest,
  'user' | 'params' | 'headers' | 'ip' | 'cookies'
> {
  /** The page the call came from, which a form's `event.url` names and a login redirect returns to. */
  path?: string;
  /** The host that page is served from, for a rule that reads it (a production or preview origin). */
  origin?: string;
}

/**
 * Field names checked, values free: a spec posts what a browser might, not
 * only what the schema accepts.
 */
type Posted<Input> = Input extends void ? void : { [K in keyof Input]?: unknown };

/**
 * Calls a remote function with `input` inside the event Kit would run it in:
 * a POST from the page at `path`, with that page's `params`, and no
 * `authorize`, since the hook leaves remote calls alone. Reads how it ended:
 * `data` (its result), `invalid`, `redirect` or `error`.
 */
export function remote<Input extends RemoteFormInput | void, Output>(
  fn: RemoteForm<Input, Output>,
  input: Posted<Input>,
  request?: RemoteRequest
): Promise<Settled>;
export function remote<Input, Output>(
  fn: RemoteQueryFunction<Input, Output> | RemoteCommand<Input, Output>,
  input: Input,
  request?: RemoteRequest
): Promise<Settled>;
export function remote(fn: unknown, input: unknown, request: RemoteRequest = {}) {
  const url = `${request.origin ?? ORIGIN}${request.path ?? '/'}`;
  const event = {
    ...eventAt(url, { method: 'POST', headers: request.headers }, null, request),
    isRemoteRequest: true
  } as unknown as RequestEvent;
  // The `$app/server` double makes every remote function a plain async function.
  const call = fn as (input: unknown) => unknown;
  return settle(() => withEvent(event, () => call(input)));
}

/** How a load, action, endpoint or remote function ended, whichever way SvelteKit expresses it. */
export type Settled =
  | { kind: 'data'; status: 200; data: unknown }
  | { kind: 'response'; status: number; response: Response }
  | { kind: 'fail'; status: number; data: unknown }
  | { kind: 'redirect'; status: number; location: string }
  | { kind: 'error'; status: number; message: string }
  | { kind: 'invalid'; issues: { path: string[]; message: string }[] };

/**
 * Runs a handler and reads its outcome: `redirect()`, `error()` and
 * `invalid()` throw, `fail()` returns, an endpoint answers a Response.
 * Anything else thrown is a real failure and propagates.
 */
export async function settle(fn: () => unknown): Promise<Settled> {
  try {
    const result = await fn();
    if (result instanceof Response) {
      return { kind: 'response', status: result.status, response: result };
    }
    if (isActionFailure(result)) return { kind: 'fail', status: result.status, data: result.data };
    return { kind: 'data', status: 200, data: result };
  } catch (e) {
    if (isRedirect(e)) return { kind: 'redirect', status: e.status, location: e.location };
    if (isHttpError(e)) return { kind: 'error', status: e.status, message: e.body.message };
    if (isValidationError(e)) {
      return {
        kind: 'invalid',
        issues: e.issues.map(({ path, message }) => ({
          // A schema's issue names each segment as `{ key }`; `invalid()`'s as the key itself.
          path: (path ?? []).map((segment) =>
            typeof segment === 'object' ? String(segment.key) : String(segment)
          ),
          message
        }))
      };
    }
    throw e;
  }
}
