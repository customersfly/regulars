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

## Scheduled jobs

The reminder and review-request emails (functional spec §4) are sent by a job that runs hourly. It
lives behind `POST /api/cron/messages`, authenticated with the `CRON_SECRET` API key, and a separate
`customersfly-cron` Worker is what calls it on a schedule — see
[`workers/cron/`](workers/cron/README.md) and [decisions.md §7](docs/decisions.md) for why the
schedule cannot live on the app's own Worker.

Run it by hand at any time:

```sh
curl -X POST -H "authorization: Bearer $CRON_SECRET" \
     -H 'content-type: application/json' -d '{}' \
     http://localhost:5199/api/cron/messages
```

It returns a summary of what was due, claimed and sent. Each send is claimed in the ledger before it
is attempted, so running it repeatedly is safe — nobody is mailed twice.

Two things must be set up by hand, once, outside the repo:

- `wrangler secret put CRON_SECRET` on **both** Workers, with the same value.
- In the Resend dashboard: add a webhook pointing at `/api/resend`, subscribed to
  `email.delivered`, `email.bounced`, `email.complained` and `email.failed`. Copy the `whsec_`
  signing secret it shows you — it is shown once — and set it as `RESEND_WEBHOOK_SECRET` on the
  Worker. The endpoint verifies that signature and rejects anything else.

  `email.clicked` is also handled, but it only ever fires if click tracking is switched on, which is
  a **domain-level** setting that rewrites the links in *every* email you send, not just review
  requests. It is off, and nothing depends on it until the owner dashboard wants a review-click
  figure.

## Building

To create a production version of your app:

```sh
npm run build
```

You can preview the production build with `npm run preview`.

> To deploy your app, you may need to install an [adapter](https://svelte.dev/docs/kit/adapters) for your target environment.
