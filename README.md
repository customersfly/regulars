# regulars

Open-source guest retention for restaurants. QR signup, welcome offers, follow-up texts and emails, review requests and referrals, with a dashboard that shows who came back.

## Tech Stack

- **[Svelte](https://svelte.dev)** (Svelte 5) - frontend framework
- **[SvelteKit](https://svelte.dev/docs/kit)** (SvelteKit 3, remote functions) - full-stack framework
- **[Tailwind CSS](https://tailwindcss.com)** (Tailwind 4) - styling
- **[shadcn-svelte](https://shadcn-svelte.com)** - UI components (built on **[bits-ui](https://bits-ui.com)**)
- **[Cloudflare Workers](https://developers.cloudflare.com/workers/)** and **R2** - hosting and file storage
- **[Postgres](https://www.postgresql.org)** (Neon or any Postgres 15+) via **[node-postgres](https://node-postgres.com)**; **[PGlite](https://pglite.dev)** for local development and tests
- **[Drizzle ORM](https://orm.drizzle.team)** (1.0) - queries and migrations
- **[Better Auth](https://better-auth.com)** - sessions and emailed sign-in codes
- **[Resend](https://resend.com)** for email, **[Twilio](https://www.twilio.com)** for SMS
- **[Valibot](https://valibot.dev)** - validation
- **[Vitest](https://vitest.dev)** - tests

## Getting Started

You need Node 26 (see `.nvmrc`). No accounts or `.env` file are needed to run it locally.

```sh
npm install
npm run dev
```

The first start creates a Postgres database in `.data/` (PGlite, in-process), migrates it and fills it with two sample restaurants and four months of history. Sign in as `admin@example.com` (the operator) or `owner@example.com` (the owner of both restaurants).

With no Resend or Twilio keys, `npm run dev` prints every email and text in the terminal instead of sending it, sign-in codes included, with each link on its own line to click, and counts it as sent. So the whole product works locally: guest signups get their welcome, campaigns send, and the hourly job (run it from **/admin/jobs**) sends follow-ups. Add a provider's keys to `.env` to send for real; a production build never prints, and without keys it sends nothing.

To start over, stop the dev server and delete `.data/`. To use a real Postgres instead, copy `.env.example` to `.env`, set `DATABASE_URL`, then run `npm run db:migrate` and `npm run db:seed`.

## Commands

| Command                           | What it does                                                                                            |
| --------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `npm run dev`                     | Dev server on PGlite (or `DATABASE_URL`).                                                               |
| `npm run build`                   | Production build for Cloudflare Workers.                                                                |
| `npm run preview`                 | Builds, then runs the built Worker locally with `wrangler dev`. It needs `DATABASE_URL` in `.dev.vars`. |
| `npm run check`                   | Type-checks Svelte and TypeScript.                                                                      |
| `npm test` / `npm run test:watch` | Runs the tests once / on change.                                                                        |
| `npm run lint` / `npm run format` | Checks / fixes formatting (Prettier).                                                                   |
| `npm run db:generate`             | Writes a migration for your schema changes into `drizzle/`.                                             |
| `npm run db:migrate`              | Applies migrations to `DATABASE_URL` (or the dev PGlite file; stop the dev server first).               |
| `npm run db:studio`               | Opens Drizzle Studio on the same database.                                                              |
| `npm run db:seed`                 | Fills an empty database with the sample data.                                                           |
| `npm run auth:schema`             | Regenerates Better Auth's tables after changing its options in `src/lib/server/auth.ts`.                |

## Deploying

1. Create a Postgres database (Neon works well), an R2 bucket named `regulars-uploads` and a queue named `regulars-sends` (`npx wrangler queues create regulars-sends`), or change the names in `wrangler.jsonc`.
2. Set the Worker's secrets: `npx wrangler secret put DATABASE_URL`, then `ORIGIN`, `BETTER_AUTH_SECRET`, and the email, SMS and Places keys you use (`.env.example` explains each).
3. In GitHub, add the repository secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` and `DATABASE_URL`. Every push to `main` then tests, migrates and deploys. Without the token the deploy workflow is skipped.

### Follow-up jobs

Reminders, review requests, referral invites and rewards, birthdays and scheduled campaigns run from an hourly job, and one-off campaigns send in batches through a Cloudflare Queue. Both are driven by a second small Worker in [`workers/jobs/`](workers/jobs/README.md), deployed with the app. **Its schedule ships switched off**: set `JOBS_SECRET` on both Workers, then set `"crons": ["0 * * * *"]` in `workers/jobs/wrangler.jsonc`. Until then, run the hourly job from **/admin/jobs**, which is also how follow-ups run under `npm run dev`. The jobs README covers the secrets, the queue and running a job by hand.

Edit `src/lib/brand.ts` to make it your own: it holds the name, contact email and postal address shown across the site and in emails.

## License

MIT
