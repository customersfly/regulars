import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { openDevDatabase } from '../src/lib/server/db/dev.ts';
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

if (!url) {
  // PGlite allows one process: stop `npm run dev` first.
  const database = await openDevDatabase();
  await database.$client.close();
  console.log(
    'The dev database in .data/pglite is migrated (sample data is written only when it has no users).',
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
    const wrote = await seed(drizzle({ client }));
    console.log(
      wrote
        ? 'Seeded. Sign in as admin@example.com or owner@example.com.'
        : 'The database already has users, so nothing was written.',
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
