import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { openDevDatabase } from '../src/lib/server/db/dev.ts';
import type { Db } from '../src/lib/server/db/index.ts';
import { seed } from '../src/lib/server/db/seed.ts';

/**
 * `npm run db:seed`: writes the development data into DATABASE_URL (migrate it first), or
 * into the dev PGlite file when unset. Writes nothing to a database that already has users.
 * `npm run dev` seeds the PGlite file by itself; this is for a hosted dev database.
 */

const url = process.env.DATABASE_URL;

if (!url) {
	// Opening the file migrates and seeds it; PGlite allows one process, so stop `npm run dev`.
	const database = await openDevDatabase();
	await (database as unknown as { $client: { close(): Promise<void> } }).$client.close();
	console.log('The dev database in .data/pglite is migrated and seeded.');
} else {
	const client = new pg.Client({ connectionString: url });
	await client.connect();
	try {
		const wrote = await seed(drizzle({ client }) as unknown as Db);
		console.log(
			wrote
				? 'Seeded. Sign in as admin@example.com or owner@example.com.'
				: 'The database already has users, so nothing was written.'
		);
	} finally {
		await client.end();
	}
}
