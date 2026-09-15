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
- **[Google Places API (New)](https://developers.google.com/maps/documentation/places/web-service)** - restaurant lookup for admin provisioning and review links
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

The project is on Neon's paid **Launch** plan on purpose: the cron Worker polls the app every minute, so the compute never suspends. See `docs/decisions.md`, "Platform".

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

Every pending migration runs inside one transaction, so `CREATE INDEX CONCURRENTLY` cannot appear in one. Write index migrations with `IF NOT EXISTS` and, for a large table, build the index by hand first; `docs/provisioning.md` has the steps.

## Scheduled jobs

The message sequence (`POST /api/cron/messages`), birthdays (`POST /api/cron/birthdays`) and the
broadcast drain (`POST /api/cron/broadcasts`) are called on a schedule by the separate
`customersfly-cron` Worker, authenticated with `CRON_SECRET`. See [`workers/cron/`](workers/cron/README.md).

Run it by hand at any time:

```sh
curl -X POST -H "authorization: Bearer $CRON_SECRET" \
     -H 'content-type: application/json' -d '{}' \
     http://localhost:5173/api/cron/messages
```

Running it repeatedly is safe; each send is claimed in the ledger before it is attempted.

Resend posts delivery events to `/api/resend`, which verifies the Svix signature and records them
against the send.

Both need secrets set on the Workers — `CRON_SECRET` and `RESEND_WEBHOOK_SECRET`, described in
`.env.example`.

## Building

To create a production version of your app:

```sh
npm run build
```

You can preview the production build with `npm run preview`.

> To deploy your app, you may need to install an [adapter](https://svelte.dev/docs/kit/adapters) for your target environment.
