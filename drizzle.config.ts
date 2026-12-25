import { defineConfig } from 'drizzle-kit';

try {
  process.loadEnvFile();
} catch {
  // No .env: fine, everything has a default.
}

const url = process.env.DATABASE_URL;

// With no DATABASE_URL, migrate and studio work on the dev PGlite file (stop `npm run dev`
// first: PGlite allows one process at a time).
export default defineConfig({
  schema: './src/lib/server/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  ...(url
    ? { dbCredentials: { url } }
    : { driver: 'pglite', dbCredentials: { url: '.data/pglite' } }),
  strict: true,
});
