# CustomersFly

A managed guest-retention service for independent restaurants. Guests join through a QR code,
receive offers, and use them online or in store. Owners see signups and offer activity.

## Documentation

| Reference                                            | Purpose                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------- |
| [Product](docs/product-spec.md)                      | Audience, service model and scope                             |
| [Functional spec](docs/functional-spec.md)           | Current behavior                                              |
| [Provisioning](docs/provisioning.md)                 | Environment setup and restaurant handover checklist           |
| [Decisions](docs/decisions.md)                       | Reasons behind constraints that are easy to undo accidentally |
| [Admin handbook](src/lib/components/admin/handbook/) | Operator instructions, served at `/admin/handbook`            |
| [Cron Worker](workers/cron/README.md)                | Schedules and local invocation                                |
| [AGENTS.md](AGENTS.md)                               | Contribution rules and architecture guardrails                |

## Stack

SvelteKit / Svelte 5, Tailwind CSS 4, shadcn-svelte, Better Auth, Drizzle / Neon Postgres,
Resend, Twilio, Google Places API, and Cloudflare Workers / R2. Versions live in `package.json`.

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
| `npm run check`                     | Svelte and TypeScript checks                             |
| `npm test`                          | All tests once; no network, secrets or external database |
| `npm run test:unit`                 | Watch tests                                              |
| `npm run lint`                      | Check formatting                                         |
| `npm run build` / `npm run preview` | Build / serve the production build locally               |
| `npm run db:studio`                 | Browse the configured database                           |
| `npm run db:seed`                   | Rebuild the development fixture, `bella-vista-kitchen`   |

The seed requires its ownership marker before replacing a restaurant. It refuses a database with
other restaurants unless `SEED_FORCE=1`; that flag does not bypass the ownership check. Its owner
email is derived from the first `LEAD_NOTIFY_EMAIL` address.

## Schema changes

1. Edit `src/lib/server/db/schema.ts`. For auth tables, change the Better Auth configuration and
   run `npm run auth:schema` instead of editing `auth.schema.ts`.
2. Run `npm run db:generate -- --name describe_the_change`.
3. Commit the schema, generated SQL and `drizzle/meta/` snapshot together.
4. Run `npm run db:migrate` against development and verify the change.

`drizzle-kit` reads `DATABASE_URL` from `.env`. Use committed migrations for deployments; do not
use `db:push` against shared environments or edit migrations already applied to retained data.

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

- **PR:** type-check, test, verify schema/migration consistency, build, create a Neon branch
  `preview/pr-<number>`, migrate it, and deploy the app's `preview` environment. Closing the PR
  deletes its Neon branch. The preview Worker and upload bucket are shared across PRs.
- **Main:** test, build, migrate production, then deploy `customersfly` and `customersfly-cron`.

Production migrations normally run through CI. The large-index procedure above is the manual
preparation exception. Previews have no schedules; keep Twilio credentials unset there. Preview
uploads go to a separate bucket, with reads falling back to production objects.

The [provisioning guide](docs/provisioning.md) covers Worker secrets, webhooks and account setup.
