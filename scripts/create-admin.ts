import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { user } from '../src/lib/server/db/auth.schema.ts';

/**
 * `npm run admin:create -- you@yourdomain.com "Your Name"`: makes that address an admin of the
 * database at DATABASE_URL (migrate it first). Adds the account if there is none and promotes
 * one that exists; running it again changes nothing. The admin then signs in at /login with a
 * code emailed to that address.
 */

const [email = '', ...words] = process.argv.slice(2);
const address = email.trim().toLowerCase();
const url = process.env.DATABASE_URL;

if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
  console.error('Give the admin’s email address: npm run admin:create -- you@yourdomain.com');
  process.exit(1);
}
if (!url) {
  console.error('Set DATABASE_URL to the database the admin signs in to.');
  process.exit(1);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  const db = drizzle({ client });
  const [existing] = await db.select().from(user).where(eq(user.email, address)).limit(1);
  if (existing?.role === 'admin') {
    console.log(`${address} is already an admin.`);
  } else if (existing) {
    await db.update(user).set({ role: 'admin' }).where(eq(user.id, existing.id));
    console.log(`${address} had an account and is now an admin.`);
  } else {
    await db.insert(user).values({
      id: crypto.randomUUID(),
      name: words.join(' ').trim() || address.split('@')[0],
      email: address,
      emailVerified: true,
      role: 'admin',
    });
    console.log(`Added ${address} as an admin. Sign in at /login with a code sent there.`);
  }
} finally {
  await client.end();
}
