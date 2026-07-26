# customersfly.com

CustomersFly is a customer-retention system designed to help independent restaurants turn first-time guests into repeat customers.

## Tech Stack

- **[SvelteKit](https://svelte.dev)** (Svelte 5, runes) - framework and routing
- **[Tailwind CSS](https://tailwindcss.com)** (Tailwind v4) - styling
- **[shadcn-svelte](https://www.shadcn-svelte.com)** - UI components
- **[Better Auth](https://better-auth.com)** - authentication
- **[Drizzle ORM](https://orm.drizzle.team)** - database queries and migrations
- **[Neon](https://neon.com)** - serverless Postgres
- **[Resend](https://resend.com)** - email delivery
- **[Twilio](https://www.twilio.com)** - SMS delivery
- **[Cloudflare Workers](https://www.cloudflare.com/products/workers)** - deployment
- **[Cloudflare R2](https://www.cloudflare.com/products/r2)** - object storage (restaurant logos and assets)

## Developing

Once you've installed dependencies with `npm install`, start a development server:

```sh
npm run dev
```

## Database migrations (Drizzle + Neon)

The Postgres database is a [Neon](https://neon.com) project with two branches:

- **`dev`** — for local development. Your local `.env` sets `DATABASE_URL` to the `dev` branch's connection string.
- **`production`** — the live database. Its connection string lives only in the `DATABASE_URL` GitHub Actions secret (used by CI to migrate) and on the deployed Worker — you never need it locally.

`drizzle-kit` reads `DATABASE_URL` from `.env` automatically, so every `db:*` script targets the `dev` branch unless you override the variable.

### Making a schema change

1. Edit the schema in `src/lib/server/db/schema.ts`. (Auth tables are generated — run `npm run auth:schema` after changing the Better Auth config instead of editing `auth.schema.ts` by hand.)

2. Generate a migration from the schema diff:

   ```sh
   npm run db:generate
   ```

   This writes a new SQL file to `drizzle/` plus a snapshot in `drizzle/meta/`. Both are part of the migration history — commit them together with the schema change. To give the file a meaningful name: `npm run db:generate -- --name add_widgets_table`.

3. Apply pending migrations to the `dev` branch:

   ```sh
   npm run db:migrate
   ```

4. Verify with the app locally (or browse the database with `npm run db:studio`).

### Applying migrations to preview and production

Never run migrations against the `production` branch manually — CI/CD does it (see `.github/workflows/`):

1. Open a PR. The **Deploy Preview** workflow verifies the schema and migrations are in sync (it re-runs `db:generate` and fails if that produces uncommitted changes in `drizzle/`), creates a throwaway Neon branch `preview/pr-<number>`, runs `npm run db:migrate` against it, and deploys a preview Worker wired to that branch.
2. Merge the PR. The **Deploy Production** workflow runs `npm run db:migrate` against the `production` branch (its connection string lives in the `DATABASE_URL` GitHub Actions secret), then deploys the Worker — so migrations are always applied before the new code goes live.

`db:migrate` only applies migration files not yet recorded in the target database's `__drizzle_migrations` table, so re-runs are safe.

### Creating the first administrator

There is no signup screen and no bootstrap environment variable: an administrator exists because a row says so. Grant one by hand, once per database — in the Neon SQL editor for `production`, or against `dev` locally:

```sql
insert into "user" (id, name, email, email_verified, role)
values (gen_random_uuid()::text, 'Your Name', 'you@example.com', true, 'admin');
```

That is the whole account. Administrators and owners have no password — they sign in with a code emailed on request — so there is nothing to hash and no second row to create. `email_verified` is `true` because entering that code proves the same thing a verification link would.

The same statement with `role` set to `'owner'` and `restaurant_id` set to a restaurant creates an owner, though the admin dashboard does that for you. To change or revoke someone's access, update or delete their row; nothing outside the database can grant it back. See [docs/decisions.md](docs/decisions.md) §5.

## Building

To create a production version of your app:

```sh
npm run build
```

You can preview the production build with `npm run preview`.

> To deploy your app, you may need to install an [adapter](https://svelte.dev/docs/kit/adapters) for your target environment.
