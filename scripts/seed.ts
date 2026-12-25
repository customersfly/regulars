import { mkdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { drizzle as drizzleLite } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import pg from 'pg';
import type { Db } from '../src/lib/server/db/index.ts';
import { seed } from '../src/lib/server/db/seed.ts';

/**
 * `npm run db:seed`: writes the development data into DATABASE_URL (migrate it first), or
 * into the dev PGlite file when unset. Writes nothing to a database that already has users.
 * `npm run dev` seeds the PGlite file by itself; this is for a hosted dev database. Its
 * accounts sign in with codes sent to example.com, so a database that is not on this machine
 * is refused unless `-- --remote` says it is a development one. For production's first admin,
 * use `npm run admin:create`.
 */

const url = process.env.DATABASE_URL;
const SIGN_IN = 'Sign in as admin@example.com or owner@example.com.';

if (!url) {
  // PGlite allows one process: stop `npm run dev` first.
  const dataDir = '.data/pglite';
  mkdirSync(dataDir, { recursive: true });
  const client = new PGlite(dataDir);
  const database = drizzleLite({ client });
  await migrate(database, { migrationsFolder: 'drizzle' });
  const wrote = await seed(database);
  await client.close();
  console.log(
    wrote
      ? `Migrated and seeded the dev database in ${dataDir}. ${SIGN_IN}`
      : `Migrated the dev database in ${dataDir}. It already has users, so nothing was seeded.`,
  );
} else {
  if (!isLocal(url) && !process.argv.includes('--remote')) {
    console.error(
      'DATABASE_URL is not on this machine, so nothing was written: the seed is sample data ' +
        'for development. Run `npm run db:seed -- --remote` if it is a development database; ' +
        'for a first admin in production, run `npm run admin:create -- you@yourdomain.com`.',
    );
    process.exit(1);
  }
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const wrote = await seed(drizzlePg({ client }) as unknown as Db);
    console.log(
      wrote ? `Seeded. ${SIGN_IN}` : 'The database already has users, so nothing was written.',
    );
  } finally {
    await client.end();
  }
}

function isLocal(connectionString: string): boolean {
  try {
    const host = new URL(connectionString).hostname.replace(/^\[|\]$/g, '');
    // No host is a Unix socket on this machine.
    return ['', 'localhost', '127.0.0.1', '::1'].includes(host);
  } catch {
    return false;
  }
}
