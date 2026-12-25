import { getRequestEvent } from '$app/server';
import { DATABASE_URL } from '$app/env/private';
import { env, waitUntil } from 'cloudflare:workers';
import type { PgAsyncDatabase, PgAsyncTransaction, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { errorCode } from '#lib/server/error-code.js';

/**
 * The database, one type for every driver: `pg` in production, PGlite in dev and tests.
 * Raw `execute` results differ by driver, so read raw SQL with `execute(query, 'objects')`.
 */
export type Db = PgAsyncDatabase<PgQueryResultHKT>;
export type Tx = PgAsyncTransaction<PgQueryResultHKT>;

let shared: Db | undefined;

/** Points `db()` at one long-lived database: the dev PGlite file, or a test's in-memory one. */
export function useDatabase(database: Db | undefined): void {
  shared = database;
}

interface Connection {
  db: Db;
  close: () => Promise<void>;
}

// Keyed by `locals`, the one object every event of a request shares. A Worker may not reuse
// a socket across requests, so each request opens its own client.
const connections = new WeakMap<App.Locals, Connection>();

/** The database for the current request, connecting on first use. */
export function db(): Db {
  if (shared) return shared;
  const { locals } = getRequestEvent();
  let connection = connections.get(locals);
  if (!connection) {
    connection = connect();
    connections.set(locals, connection);
  }
  return connection.db;
}

const CONNECT_TIMEOUT_MS = 10_000;

function connect(): Connection {
  const connectionString = env.HYPERDRIVE?.connectionString || DATABASE_URL;
  if (!connectionString) {
    throw new Error('No database configured: set DATABASE_URL or bind HYPERDRIVE.');
  }
  // `pg` waits forever by default, and a database that accepts and then says nothing never refuses.
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: CONNECT_TIMEOUT_MS });
  // A connection lost later fails its queries, which report it; unheard, this event would throw.
  client.on('error', () => {});
  const refused = new Promise<never>((_, reject) => {
    client.connect().catch((e: unknown) => {
      console.error(`db: could not connect: ${errorCode(e)}`);
      reject(e);
    });
  });
  // Handled here too, for a request that ends without waiting on a query.
  refused.catch(() => {});
  // Queries queue in `pg` until the connection is up, but it leaves them pending if it never is.
  const query = client.query.bind(client) as (...args: unknown[]) => Promise<unknown>;
  client.query = ((...args: unknown[]) =>
    Promise.race([refused, query(...args)])) as typeof client.query;
  return {
    db: drizzle({ client }) as unknown as Db,
    // On Workers a socket that never opened never reports its close, so a refusal ends the wait.
    close: () => Promise.race([refused, client.end()]).catch(() => {}),
  };
}

/**
 * Closes the request's connection once `response` has been fully sent, so a streamed body
 * can still read. Called by the server hook on every response.
 */
export function closeAfter(locals: App.Locals, response: Response): Response {
  const connection = connections.get(locals);
  if (!connection) return response;
  connections.delete(locals);
  if (!response.body) {
    waitUntil(connection.close());
    return response;
  }
  const { readable, writable } = new TransformStream();
  waitUntil(response.body.pipeTo(writable).finally(connection.close));
  return new Response(readable, response);
}
