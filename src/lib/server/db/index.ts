import { getRequestEvent } from '$app/server';
import { DATABASE_URL } from '$app/env/private';
import { env, waitUntil } from 'cloudflare:workers';
import type { PgAsyncDatabase, PgAsyncTransaction, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';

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
  client: pg.Client;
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

function connect(): Connection {
  const connectionString = env.HYPERDRIVE?.connectionString || DATABASE_URL;
  if (!connectionString) {
    throw new Error('No database configured: set DATABASE_URL or bind HYPERDRIVE.');
  }
  const client = new pg.Client({ connectionString });
  // Queries queue until the connection is up, and fail with its error if it never is.
  client.connect().catch(() => {});
  return { db: drizzle({ client }) as unknown as Db, client };
}

/**
 * Closes the request's connection once `response` has been fully sent, so a streamed body
 * can still read. Called by the server hook on every response.
 */
export function closeAfter(locals: App.Locals, response: Response): Response {
  const connection = connections.get(locals);
  if (!connection) return response;
  connections.delete(locals);
  const close = () => connection.client.end().catch(() => {});
  if (!response.body) {
    waitUntil(close());
    return response;
  }
  const { readable, writable } = new TransformStream();
  waitUntil(response.body.pipeTo(writable).finally(close));
  return new Response(readable, response);
}
