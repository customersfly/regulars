import { isActionFailure, isHttpError, isRedirect, type Cookies } from '@sveltejs/kit';

type Fields = Record<string, string | File>;

/** `fields` as the body of a posted form. */
export function formOf(fields: Fields = {}): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return form;
}

/** `fields` posted to `url`, as far as a form action reads its event. Specs add the rest. */
export function formEvent(url: string, fields: Fields = {}) {
  return {
    url: new URL(url),
    request: new Request(url, { method: 'POST', body: formOf(fields) })
  };
}

/** The address every event comes from unless a spec says otherwise. */
export const CLIENT_IP = '203.0.113.9';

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
  /** The Worker's bindings, for a route that reads a bucket. */
  platform?: App.Platform;
  ip?: string;
  /** The cookies the request carries, by name. */
  cookies?: Record<string, string>;
}

/**
 * An event for `routeId` as the hook hands it on: authorized, with
 * `locals.restaurant` loaded. Throws exactly what the hook would. Guest routes
 * pass `authorize` untouched, so this builds their events too.
 */
export async function routeEvent(routeId: string, request: RouteRequest = {}) {
  const { authorize } = await import('$lib/server/access');
  const params = request.params ?? {};
  const path =
    request.path ?? routeId.replace(/\[(\w+)\]/g, (_, name: string) => params[name] ?? name);
  const url = `https://test.local${path}`;
  const method = request.method ?? (request.fields || request.body ? 'POST' : 'GET');
  const body = request.fields ? formOf(request.fields) : request.body;
  const jar = new Map(Object.entries(request.cookies ?? {}));
  const cookies = {
    get: (name: string) => jar.get(name),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
    serialize: (name: string, value: string) => `${name}=${value}`
  } as Cookies;
  const event = {
    url: new URL(url),
    request: new Request(url, { method, body, headers: request.headers }),
    params,
    route: { id: routeId },
    locals: { user: request.user } as App.Locals,
    platform: request.platform,
    cookies,
    getClientAddress: () => request.ip ?? CLIENT_IP
  };
  await authorize(event);
  return event;
}

/** How a load, action or endpoint ended, whichever way SvelteKit expresses it. */
export type Settled =
  | { kind: 'data'; status: 200; data: unknown }
  | { kind: 'response'; status: number; response: Response }
  | { kind: 'fail'; status: number; data: unknown }
  | { kind: 'redirect'; status: number; location: string }
  | { kind: 'error'; status: number; message: string };

/**
 * Runs a handler and reads its outcome: `redirect()` and `error()` throw,
 * `fail()` returns, an endpoint answers a Response. Anything else thrown is
 * a real failure and propagates.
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
    throw e;
  }
}
