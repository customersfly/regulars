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

The project is on Neon's paid **Launch** plan on purpose: the cron Worker polls the app every minute, so the production compute never suspends and uses more compute-hours than the Free plan allows. See `docs/decisions.md`, "The database never sleeps, so the Neon project is on a paid plan".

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

**Every pending migration runs inside one transaction**, so a failure anywhere rolls back all of them and nothing is left half-applied. The cost is that statements Postgres refuses inside a transaction block cannot appear in a migration at all — `CREATE INDEX CONCURRENTLY`, `VACUUM`, `CREATE DATABASE`. If you need one, apply it by hand against the target first and write the migration so it becomes a no-op (`CREATE INDEX IF NOT EXISTS`); `docs/provisioning.md` has the runbook, and `drizzle/0022_sequence_due_indexes.sql` is the worked example. Two guards in `src/tests/meta.spec.ts` hold this up: one fails the suite if `CONCURRENTLY` reaches a migration, the other if a new migration creates an index without `IF NOT EXISTS`.

## Scheduled jobs

The reminder and review-request emails (functional spec §4) are sent by a job that runs hourly. It
lives behind `POST /api/cron/messages`, authenticated with the `CRON_SECRET` API key, and a separate
`customersfly-cron` Worker is what calls it on a schedule. Birthdays are a second hourly job behind
`POST /api/cron/birthdays`, on the same Worker half an hour later; broadcasts drain every minute
behind `POST /api/cron/broadcasts`. See
[`workers/cron/`](workers/cron/README.md) and [decisions.md, "The schedule is a separate Worker"](docs/decisions.md) for why the
schedule cannot live on the app's own Worker.

Run it by hand at any time:

```sh
curl -X POST -H "authorization: Bearer $CRON_SECRET" \
     -H 'content-type: application/json' -d '{}' \
     http://localhost:5173/api/cron/messages
```

It returns a summary of what was due, claimed and sent. Each send is claimed in the ledger before it
is attempted, so running it repeatedly is safe — nobody is mailed twice.

Delivery outcomes come back the other way: Resend posts to `/api/resend`, which verifies the
signature on each event and records deliveries, bounces and complaints against the send they belong
to ([decisions.md, "The Resend webhook verifies a signature"](docs/decisions.md)).

Both need secrets set on the Workers — `CRON_SECRET` and `RESEND_WEBHOOK_SECRET`, described in
`.env.example`.

## Building

To create a production version of your app:

```sh
npm run build
```

You can preview the production build with `npm run preview`.

> To deploy your app, you may need to install an [adapter](https://svelte.dev/docs/kit/adapters) for your target environment.
