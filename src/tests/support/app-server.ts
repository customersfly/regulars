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
 * instead; `settle` reads both as `kind: 'invalid'`), and its handler gets the
 * same `issue` proxy Kit builds. A query or command answers a bad argument
 * with a 400. A query cannot read `url`, `params` or `route`, as in Kit.
 *
 * Not emulated: FormData parsing (specs pass the object Kit would build, so an
 * empty file input is simply left out), `fields`, `result`, `pending`,
 * `enhance`, `for()`, refreshes, caching, `query.batch`, `prerender`.
 *
 * `getRequestEvent()` is the event `withEvent` is running, or `undefined`
 * outside one: Better Auth's cookie plugin asks outside any request in the
 * auth specs and must keep getting nothing.
 */

// A global symbol, not module scope: the mock factory in setup.ts can be
// re-run, and every run must share the one store `remote()` writes.
const STORE = Symbol.for('customersfly.tests.requestEvent');

interface Cache {
  [STORE]?: AsyncLocalStorage<RequestEvent>;
}

function store(): AsyncLocalStorage<RequestEvent> {
  return ((globalThis as Cache)[STORE] ??= new AsyncLocalStorage<RequestEvent>());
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

type Internals = { type: 'form' | 'query' | 'command'; id: string; name: string };

/** Kit's remote transform writes `__.id` and `__.name` on every export of a remote module. */
function remoteFunction<F extends (...args: never[]) => unknown>(type: Internals['type'], fn: F) {
  return Object.assign(fn, { __: { type, id: '', name: '' } satisfies Internals });
}

type Handler = (...args: unknown[]) => unknown;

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

function argumentOnly(type: 'query' | 'command', schemaOrFn: unknown, maybeFn?: Handler) {
  const { fn, schema, takesInput } = overload(schemaOrFn, maybeFn);
  return remoteFunction(type, async (arg?: unknown) => {
    if (!takesInput) {
      if (arg !== undefined) error(400, 'Bad Request');
      return run(type, () => fn());
    }
    let value = arg;
    if (schema) {
      const validated = await schema['~standard'].validate(arg);
      if (validated.issues) error(400, 'Bad Request');
      value = validated.value;
    }
    return run(type, () => fn(value));
  });
}

export const query = (schemaOrFn: unknown, maybeFn?: Handler) =>
  argumentOnly('query', schemaOrFn, maybeFn);

export const command = (schemaOrFn: unknown, maybeFn?: Handler) =>
  argumentOnly('command', schemaOrFn, maybeFn);

/** Inside a query Kit hides what would make its answer depend on the page that asked. */
function run(type: 'query' | 'command', fn: () => unknown) {
  const event = getRequestEvent();
  if (type !== 'query' || !event) return fn();
  const hidden = { ...event };
  for (const property of ['url', 'params', 'route']) {
    Object.defineProperty(hidden, property, {
      enumerable: false,
      get() {
        throw new Error(`Cannot access event.${property} in a remote query`);
      }
    });
  }
  return withEvent(hidden, fn);
}

/**
 * Kit's `create_issues()`: `issue('msg')` is a form-level issue, `issue.a.b('msg')`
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
