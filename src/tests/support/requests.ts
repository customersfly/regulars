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

interface RouteRequest {
  user?: unknown;
  params?: Record<string, string>;
  /** The path requested; defaults to the route id with its params filled in. */
  path?: string;
  /** A posted form; omitted for a GET. */
  fields?: Fields;
}

/**
 * An event for `routeId` as the hook hands it on: authorized, with
 * `locals.restaurant` loaded. Throws exactly what the hook would.
 */
export async function routeEvent(routeId: string, request: RouteRequest = {}) {
  const { authorize } = await import('$lib/server/access');
  const params = request.params ?? {};
  const path =
    request.path ?? routeId.replace(/\[(\w+)\]/g, (_, name: string) => params[name] ?? name);
  const url = `https://test.local${path}`;
  const event = {
    url: new URL(url),
    request: request.fields
      ? new Request(url, { method: 'POST', body: formOf(request.fields) })
      : new Request(url),
    params,
    route: { id: routeId },
    locals: { user: request.user } as App.Locals,
    platform: undefined,
    getClientAddress: () => '203.0.113.9'
  };
  await authorize(event);
  return event;
}
