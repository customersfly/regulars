# CustomersFly

A managed guest-retention service for independent restaurants. Guests join through a QR code,
receive offers, and use them online or in store. Owners see signups and offer activity.

## Documentation

| Reference                                            | Purpose                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------- |
| [Product](docs/product-spec.md)                      | Audience, service model and scope                             |
| [Functional spec](docs/functional-spec.md)           | Current behavior                                              |
| [Architecture](docs/architecture.md)                 | Modules, data model, how a send flows, authorization          |
| [Provisioning](docs/provisioning.md)                 | Environment setup and restaurant handover checklist           |
| [Decisions](docs/decisions.md)                       | Reasons behind constraints that are easy to undo accidentally |
| [Admin handbook](src/lib/components/admin/handbook/) | Operator instructions, served at `/admin/handbook`            |
| [Cron Worker](workers/cron/README.md)                | Schedules and local invocation                                |
| [AGENTS.md](AGENTS.md)                               | Contribution rules and architecture guardrails                |

## Tech Stack

- **[SvelteKit 3](https://svelte.dev)** (Svelte 5, runes) - framework and routing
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

## Local development

Use Node 24, matching CI.

```sh
npm ci
cp .env.example .env
# Set DATABASE_URL to the development database and fill in the needed secrets.
npm run db:migrate
npm run dev
```

[.env.example](.env.example) describes each setting. Never use production credentials for local
development. Local sends use real providers when configured; blank Twilio settings disable SMS.

| Command                             | Purpose                                                  |
| ----------------------------------- | -------------------------------------------------------- |
| `npm run check`                     | Svelte and TypeScript checks (app)                       |
| `npm run check:cron`                | TypeScript check for the cron Worker                     |
| `npm test`                          | All tests once; no network, secrets or external database |
| `npm run test:unit`                 | Watch tests                                              |
| `npm run lint`                      | Check formatting (enforced on PRs)                       |
| `npm run build` / `npm run preview` | Build / serve the production build locally               |
| `npm run db:studio`                 | Browse the configured database                           |
| `npm run db:seed`                   | Rebuild the development fixture, `bella-vista-kitchen`   |

The seed requires its ownership marker before replacing a restaurant. It refuses a database with
other restaurants unless `SEED_FORCE=1`; that flag does not bypass the ownership check. Its owner
email is derived from the first `LEAD_NOTIFY_EMAIL` address.

## Schema changes

The Neon database has two persistent branches:

- **`dev`**: local development. Set your local `.env` `DATABASE_URL` to this branch's connection string.
- **`production`**: the live database. Its connection string belongs in the `DATABASE_URL` GitHub
  Actions secret and on the deployed app Worker; you do not need it locally.

`drizzle-kit` reads `DATABASE_URL` from `.env` automatically. Database commands target whichever
connection it contains, so keep the local value pointed at `dev`.

### Making a schema change

1. Edit `src/lib/server/db/schema.ts`. For auth tables, change the Better Auth configuration and
   run `npm run auth:schema` instead of editing `auth.schema.ts`.
2. Generate a migration:

   ```sh
   npm run db:generate -- --name describe_the_change
   ```

   This writes SQL to `drizzle/` and a snapshot to `drizzle/meta/`. Commit both with the schema change.

3. Apply pending migrations to development:

   ```sh
   npm run db:migrate
   ```

4. Verify the change in the app, or browse the database with `npm run db:studio`.

`db:migrate` applies only migrations not yet recorded in the target database's
`__drizzle_migrations` table. Use committed migrations for deployments; do not use `db:push`
against shared environments or edit migrations already applied to retained data.

### Large indexes

Migrations run in a transaction, so they cannot contain `CREATE INDEX CONCURRENTLY`. Index
migrations need `IF NOT EXISTS` and a resettable `lock_timeout`, enforced by `meta.spec.ts`.
For a table too large to index during deployment:

1. Prepare the migration with those guards.
2. Build the exact index manually on the target database with `CONCURRENTLY`, outside a transaction.
3. Verify its definition and validity in `pg_index`; `IF NOT EXISTS` checks the name only.
4. Merge. The migration skips the already-built index.

## Deployment

GitHub Actions deploys both Workers using the Cloudflare adapter already configured in
`vite.config.ts`:

- **PR:** lint, type-check both Workers, test, verify schema/migration consistency, build, create
  a Neon branch `preview/pr-<number>`, migrate it, and deploy a Worker Preview named
  `pr-<number>` under the `customersfly` Worker, at
  `https://pr-<number>-customersfly.customersfly.workers.dev`, recorded on the PR as a GitHub
  Deployment.
  Each Preview carries its own `DATABASE_URL` and `ORIGIN`; every other secret comes
  from the Previews Base configuration (`wrangler preview base-config secret put`), which new
  Previews copy when created. Closing the PR deletes the Neon branch and the Preview. The preview
  upload bucket is shared across PRs.
- **Main:** type-check both Workers, test, build, migrate production, then deploy `customersfly`
  and `customersfly-cron`.

Production migrations normally run through CI. The large-index procedure above is the manual
preparation exception. Previews have no schedules; keep Twilio credentials unset there. Preview
uploads go to a separate bucket, with reads falling back to production objects.

The [provisioning guide](docs/provisioning.md) covers Worker secrets, webhooks and account setup.

## Scheduled jobs

The message sequence (`POST /api/cron/messages`), birthdays (`POST /api/cron/birthdays`) and
broadcast drain (`POST /api/cron/broadcasts`) run through the separate `customersfly-cron` Worker,
authenticated with `CRON_SECRET`. See the [cron guide](workers/cron/README.md) for schedules and
local Worker setup.

To invoke the local message sequence directly:

```sh
curl -X POST -H "authorization: Bearer $CRON_SECRET" \
     -H 'content-type: application/json' -d '{}' \
     http://localhost:5173/api/cron/messages
```

Each scheduled send claims its ledger row before the provider call. Failed records require an
admin retry. The every-minute broadcast drain keeps the Neon compute awake, which is why the
project is on a paid plan; see [decisions](docs/decisions.md#platform).

Resend posts delivery events to `/api/resend`, which verifies the Svix signature and updates the
send record. Set matching `CRON_SECRET` values on both Workers and `RESEND_WEBHOOK_SECRET` on the
app Worker, as described in [.env.example](.env.example).

## Building

Create a production build:

```sh
npm run build
```

Serve it locally with `npm run preview`, which runs the built Worker under `wrangler dev` with the
bindings in `wrangler.jsonc` (the server output imports `cloudflare:workers`, so Vite's own preview
cannot run it). Deployment runs through GitHub Actions as described above.
