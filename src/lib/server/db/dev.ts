import { mkdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { seed } from './seed.ts';

/**
 * The accountless dev database: a PGlite file under `.data/`, migrated on every open and
 * seeded once. Loaded by `npm run dev` and `npm run db:seed` with no DATABASE_URL; never part
 * of a build.
 */
export async function openDevDatabase() {
  const dataDir = '.data/pglite';
  // PGlite creates its own folder but not the parents.
  mkdirSync(dataDir, { recursive: true });
  const database = drizzle({ client: new PGlite(dataDir) });
  await migrate(database, { migrationsFolder: 'drizzle' });
  if (await seed(database)) {
    console.log(
      'Dev database created in .data/ and seeded. Sign in as admin@example.com or owner@example.com.',
    );
  }
  return database;
}
