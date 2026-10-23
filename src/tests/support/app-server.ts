import { AsyncLocalStorage } from 'node:async_hooks';
import { error, invalid, type RequestEvent } from '@sveltejs/kit';

/**
 * What `$app/server` is under vitest (setup.ts swaps it in). Not named
 * `remote.ts`: SvelteKit treats any file with a `remote` segment as a remote
 * module and refuses its exports.
 *
 * `form`, `query` and `command` return plain async functions of their input,
 * validated with the Standard Schema exactly as Kit validates it. A form's
 * schema failure throws `invalid(...issues)` (Kit records it on the form
 * instead; `settle` reads both as `kind: 'invalid'`) and its handler gets the
 * same `issue` proxy Kit builds. A query or command answers a bad argument
 * with a 400; a query cannot read `url`, `params` or `route`, as in Kit.
 *
 * Not emulated: FormData parsing (specs pass the object Kit would build, so an
 * empty file input is simply left out, and a `.for(key)` instance's key is
 * posted by the spec as `id`), `fields`, `result`, `pending`, `enhance`,
 * refreshes and caching.
 *
 * `getRequestEvent()` is the event `withEvent` is running, or `undefined`
 * outside one: Better Auth's cookie plugin asks outside any request in the
 * auth specs and must keep getting nothing.
 */

// A global symbol, not module scope: the mock factory in setup.ts can be
// re-run, and every run must share the one store `remote()` writes.
const STORE = Symbol.for('customersfly.tests.requestEvent');

function store(): AsyncLocalStorage<RequestEvent> {
  const cache = globalThis as { [STORE]?: AsyncLocalStorage<RequestEvent> };
  return (cache[STORE] ??= new AsyncLocalStorage<RequestEvent>());
}

/** Runs `fn` as the request `event`, as Kit runs a remote function. */
export function withEvent<T>(event: RequestEvent, fn: () => T): T {
  return store().run(event, fn);
}

export function getRequestEvent(): RequestEvent {
  return store().getStore() as RequestEvent;
}

/** A Standard Schema issue, as `invalid` takes it. */
type Issue = Exclude<Parameters<typeof invalid>[number], string>;

type Validated = { value: unknown; issues?: undefined } | { issues: readonly Issue[] };

/** The part of a Standard Schema (valibot's, here) Kit calls. */
interface Schema {
  '~standard': { validate(value: unknown): Validated | Promise<Validated> };
}

type Handler = (...args: unknown[]) => unknown;

/** Kit's remote transform writes `__.id` and `__.name` on every export of a remote module. */
function remoteFunction<F extends (...args: never[]) => unknown>(
  type: 'form' | 'query' | 'command',
  fn: F
) {
  return Object.assign(fn, { __: { type, id: '', name: '' } });
}

/** The schema and handler from Kit's overloads: `(fn)`, `('unchecked', fn)` or `(schema, fn)`. */
function overload(schemaOrFn: unknown, maybeFn?: Handler) {
  const fn = (maybeFn ?? schemaOrFn) as Handler;
  const schema = maybeFn && schemaOrFn !== 'unchecked' ? (schemaOrFn as Schema) : undefined;
  return { fn, schema, takesInput: Boolean(maybeFn) };
}

export function form(schemaOrFn: unknown, maybeFn?: Handler) {
  const { fn, schema, takesInput } = overload(schemaOrFn, maybeFn);
  return remoteFunction('form', async (input?: unknown) => {
    let data = input;
    if (schema) {
      const validated = await schema['~standard'].validate(input);
      if (validated.issues) invalid(...validated.issues);
      data = validated.value;
    }
    return takesInput ? fn(data, issueProxy()) : fn();
  });
}

function withArgument(type: 'query' | 'command', schemaOrFn: unknown, maybeFn?: Handler) {
  const { fn, schema, takesInput } = overload(schemaOrFn, maybeFn);
  return remoteFunction(type, async (arg?: unknown) => {
    let value = arg;
    if (!takesInput && arg !== undefined) error(400, 'Bad Request');
    if (schema) {
      const validated = await schema['~standard'].validate(arg);
      if (validated.issues) error(400, 'Bad Request');
      value = validated.value;
    }
    const run = () => (takesInput ? fn(value) : fn());
    return type === 'query' ? hidingPage(run) : run();
  });
}

export const query = (schemaOrFn: unknown, maybeFn?: Handler) =>
  withArgument('query', schemaOrFn, maybeFn);

export const command = (schemaOrFn: unknown, maybeFn?: Handler) =>
  withArgument('command', schemaOrFn, maybeFn);

/** Inside a query Kit hides what would make its answer depend on the page that asked. */
function hidingPage<T>(fn: () => T): T {
  const event = getRequestEvent();
  if (!event) return fn();
  const hidden = { ...event };
  for (const property of ['url', 'params', 'route']) {
    Object.defineProperty(hidden, property, {
      get() {
        throw new Error(`Cannot access event.${property} in a remote query`);
      }
    });
  }
  return withEvent(hidden, fn);
}

/**
 * Kit's `issue` argument: `issue('msg')` is a form-level issue, `issue.a.b('msg')`
 * and `issue.list[0]('msg')` one on that path.
 */
function issueProxy(path: (string | number)[] = []): unknown {
  const create = (message: string): Issue => ({ message, path });
  return new Proxy(create, {
    get(target, prop) {
      if (typeof prop === 'symbol') return Reflect.get(target, prop);
      return issueProxy([...path, /^\d+$/.test(prop) && path.length ? Number(prop) : prop]);
    }
  });
}
