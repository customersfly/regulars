# regulars

Open-source guest retention for restaurants. QR signup, welcome offers, follow-up texts and emails, review requests and referrals, with a dashboard that shows who came back.

## Tech Stack

- **[Svelte](https://svelte.dev)** (Svelte 5) - frontend framework
- **[SvelteKit](https://svelte.dev/docs/kit)** (SvelteKit 3, remote functions) - full-stack framework
- **[Tailwind CSS](https://tailwindcss.com)** (Tailwind 4) - styling
- **[shadcn-svelte](https://shadcn-svelte.com)** - UI components (built on **[bits-ui](https://bits-ui.com)**)
- **[Cloudflare Workers](https://developers.cloudflare.com/workers/)**, **R2** and **Queues** - hosting, file storage and campaign batches
- **[Postgres](https://www.postgresql.org)** (Neon or any Postgres 15+) via **[node-postgres](https://node-postgres.com)**; **[PGlite](https://pglite.dev)** for local development and tests
- **[Drizzle ORM](https://orm.drizzle.team)** (1.0) - queries and migrations
- **[Better Auth](https://better-auth.com)** - sessions and emailed sign-in codes
- **[Resend](https://resend.com)** for email, **[Twilio](https://www.twilio.com)** for SMS
- **[Valibot](https://valibot.dev)** - validation
- **[Vitest](https://vitest.dev)** - tests
- **[Oxlint](https://oxc.rs/docs/guide/usage/linter)** and **[Oxfmt](https://oxc.rs/docs/guide/usage/formatter)** - linting and formatting

## What this is and is not

It works end to end: a guest scans a restaurant's code and signs up, gets a welcome email and text with up to five gifts to pick from, and uses one online, by phone or in store. An hourly job sends the follow-ups (a reminder while a gift is unused, a Google review request after it is used, a referral invite and rewards, birthday offers) and starts scheduled campaigns. Owners see results and run campaigns; an operator sets restaurants up, looks guests up and sends failed messages again. It runs many restaurants from one deployment.

Deliberately left out:

- **The schedule ships switched off**, so a fork sends nothing time-based until you turn it on (see [Deploying](#deploying)).
- **No one-click unsubscribe.** Emails carry an unsubscribe link and a `List-Unsubscribe` header, but no `List-Unsubscribe-Post` endpoint, which Gmail and Yahoo require of bulk senders.
- **No delivery callbacks for texts.** "Sent" means Twilio accepted it. Email bounces and complaints do come back through the Resend webhook.
- **No billing, no self-serve sign-up.** Restaurants and owners are created by an admin; the only accounts are the ones you add.
- **No revenue figures.** The order happens on the restaurant's own site or till, which this code never sees.
- **Texts stay at home.** Guests are texted only in the countries `SMS_COUNTRY_CODES` lists (blank is +1: the US, Canada and the Caribbean countries that share it); signup refuses any other number.

Not yet proven in production: the tests and local runs use stand-ins for Resend, Twilio and Google Places, and the code has not been run against live accounts. The content security policy has been checked on the built Worker for the public pages and under `npm run dev` for the signed-in ones, not on a deployment.

What needs paid plans or approval: texting US numbers needs Twilio A2P 10DLC registration (or a verified toll-free number) before carriers deliver, and every text costs money. Sending email needs a domain verified in Resend. The Cloudflare Workers Free plan runs it, but its 10 ms of CPU a request is tight for a batch of emails; the Paid plan is comfortable. Each deployed request makes at most `SENDS_PER_REQUEST` provider calls (default 40, under the Free plan's 50 subrequests; the rest wait for the next batch or run); raise it on the Paid plan. Google review counts need a Places API key with billing on.

## Getting Started

You need Node 26 (see `.nvmrc`; `.npmrc` sets `engine-strict`, so an older Node stops the install). No accounts or `.env` file are needed to run it locally.

```sh
npm install
npm run dev
```

`npm install` takes about a minute. npm 12 skips dependencies' install scripts unless they are allowed; `allowScripts` in `package.json` allows the two this needs (`workerd` and `esbuild`), so it needs no flags.

Open http://localhost:5173. The first request takes about 20 seconds: it creates a Postgres database in `.data/` (PGlite, in-process), migrates it and fills it with two sample restaurants and four months of history. Later requests are fast.

With no Resend or Twilio keys, `npm run dev` prints every email and text in the terminal instead of sending it, with each link on its own line, and records it as sent. So the whole product works locally:

1. **Sign in** at `/login` as `admin@example.com` (the operator) or `owner@example.com` (the owner of both restaurants). The six-digit code appears in the terminal.
2. **Join as a guest** at `/hearth-and-barley/vip` (the sample restaurant's QR page). The welcome email and text appear in the terminal; open the printed `/go/...` link to pick and use a gift.
3. **Run the follow-ups** from **/admin/jobs** with **Run the hourly job now**. The seed leaves follow-ups owed that come due over the following days, so right after a fresh seed the job may find nothing to send. Campaigns from an owner's **Campaigns** page send straight away.
4. **Try the demo** at `/demo`, which builds its own restaurant on the first visit.

To start over, stop the dev server and delete `.data/`. To use a real Postgres instead, copy `.env.example` to `.env`, set `DATABASE_URL`, then run `npm run db:migrate` and `npm run db:seed` (`npm run db:seed -- --remote` for a database on another machine, such as a Neon branch).

## Commands

| Command                           | What it does                                                                                                                                                                                                             |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run dev`                     | Dev server on PGlite (or `DATABASE_URL`), at http://localhost:5173.                                                                                                                                                      |
| `npm run build`                   | Production build for Cloudflare Workers.                                                                                                                                                                                 |
| `npm run preview`                 | Builds, then runs the built Worker locally with `vite preview`. It needs `DATABASE_URL`, `ORIGIN` and `BETTER_AUTH_SECRET` in `.dev.vars`.                                                                               |
| `npm run check` / `check:watch`   | Type-checks Svelte and TypeScript, once / on change.                                                                                                                                                                     |
| `npm test` / `npm run test:watch` | Runs the tests once / on change. No network, secrets or database needed.                                                                                                                                                 |
| `npm run lint`                    | Lints with Oxlint. `npm run lint -- --fix` applies the safe fixes.                                                                                                                                                       |
| `npm run format` / `format:check` | Formats every file with Oxfmt / only checks.                                                                                                                                                                             |
| `npm run db:generate`             | Writes a migration for your schema changes into `drizzle/`.                                                                                                                                                              |
| `npm run db:migrate`              | Applies migrations to `DATABASE_URL`, or to the dev PGlite file when it is unset (stop the dev server first: PGlite allows one process).                                                                                 |
| `npm run db:studio`               | Opens Drizzle Studio on the same database.                                                                                                                                                                               |
| `npm run db:seed`                 | Writes the sample data into a database with no users (migrate it first). Without `DATABASE_URL` it migrates and seeds the dev PGlite file; stop the dev server first. A database on another machine needs `-- --remote`. |
| `npm run admin:create -- EMAIL`   | Makes `EMAIL` an admin of the database at `DATABASE_URL`, adding the account if needed. Safe to run twice.                                                                                                               |
| `npm run auth:schema`             | Regenerates Better Auth's tables after changing its options in `src/lib/server/auth.ts`.                                                                                                                                 |

## Deploying

1. **Create the pieces.** A Postgres database (Neon works well), an R2 bucket (`npx cf r2 buckets create --name regulars-uploads`) and a queue (`npx cf queues create --queue-name regulars-sends`). Other names go in `cloudflare.config.ts` and `workers/jobs/cloudflare.config.ts`. Sign in first with `npx cf auth login`.
2. **Set the app's secrets** with `npx cf workers secrets update NAME --worker regulars` (a secret is set on a Worker that exists, so on a new account deploy once first): `DATABASE_URL`, `ORIGIN` (your public URL), `BETTER_AUTH_SECRET` (`openssl rand -hex 32`), `JOBS_SECRET`, and the keys you use: `RESEND_API_KEY` and `EMAIL_FROM`, `RESEND_WEBHOOK_SECRET`, `LEAD_NOTIFY_EMAIL`, the four `TWILIO_*` values, `SMS_COUNTRY_CODES` if you text beyond +1, `GOOGLE_PLACES_API_KEY`, and `SENDS_PER_REQUEST` on the Workers Paid plan. `.env.example` explains each. Without `ORIGIN` or a 32-character `BETTER_AUTH_SECRET` the app refuses to start sessions, so nobody can sign in; without `ORIGIN` the jobs endpoints also answer 500 and send nothing, and campaigns send inline instead of through the queue.
3. **Deploy.** In GitHub, add the repository secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` and `DATABASE_URL`. Every push to `main` then tests, builds, migrates and deploys both Workers; without the token the deploy workflow is skipped. By hand: `DATABASE_URL=... npm run db:migrate`, `npx cf deploy` (it builds first), then `npx vite build && npx cf deploy --prebuilt` from `workers/jobs`.
4. **Add yourself as the first admin.** There is no sign-up and the seed's accounts are for development (`npm run db:seed` refuses a database on another machine), so make your own account an admin, then sign in at `/login` with a code sent to that address:

   ```sh
   DATABASE_URL=... npm run admin:create -- you@yourdomain.com "Your Name"
   ```

   Restaurants and their owners are then created from the console; owners get their own invitation email.

5. **Point Resend's webhook** at `https://your-origin/api/resend` for the bounced, failed, suppressed and complained events, and set its signing secret as `RESEND_WEBHOOK_SECRET`.

### Pull request previews

`.github/workflows/deploy-preview.yml` gives each pull request its own copy of the app at `https://pr-<number>-regulars.<your-subdomain>.workers.dev`, on its own Neon branch: a copy of production's database that only that pull request migrates and writes to. The address shows on the pull request as a deployment, and closing the pull request deletes both. A preview has its own bucket and no queue or jobs Worker, so a campaign sent there goes out inline. Without the two Neon secrets below, the workflow skips. To set previews up:

1. **GitHub secrets** `NEON_API_KEY` and `NEON_PROJECT_ID`, beside the three the production deploy uses. The Cloudflare token must be allowed to edit the `regulars` Worker.
2. **GitHub secret** `PREVIEW_SEND_ONLY_TO`: the domains (`@yourdomain.com`) or addresses a preview may email, comma-separated, including the one you sign in with. The branch holds production's guests and the preview a live email key, so every preview gets this as `SEND_ONLY_TO` and refuses to mail anyone else. Texts are not fenced: keep the `TWILIO_*` values out of the preview secrets.
3. **A bucket for previews:** `npx cf r2 buckets create --name regulars-uploads-preview`. Previews share it, apart from production's files.
4. **Preview secrets** on the `regulars` Worker, in the dashboard: `BETTER_AUTH_SECRET`, `RESEND_API_KEY` and `EMAIL_FROM`. Leave `DATABASE_URL` and `ORIGIN` out; the workflow sets them for each pull request.
5. **Your workers.dev subdomain** in the workflow's `ORIGIN` line.

### Follow-up jobs

Reminders, review requests, referral invites and rewards, birthdays, scheduled campaigns, the daily Google review count, the deletion of week-old demo guests (opening or joining the demo does it too, so with the schedule off they stay until somebody does) and the clean-up of spent rate limits run from an hourly job, and campaigns sent now go out in batches through the queue. Both are driven by a second small Worker in [`workers/jobs/`](workers/jobs/README.md), deployed with the app. **Its schedule ships switched off**: set `ORIGIN` on the app (job links come from it alone) and `JOBS_SECRET` on both Workers (`npx cf workers secrets update JOBS_SECRET --worker regulars-jobs` for the second), then add the `triggers.scheduled` line in `workers/jobs/cloudflare.config.ts` and deploy. Until then, run the hourly job from **/admin/jobs**, which is also how follow-ups run under `npm run dev`. The jobs README covers the secrets, the queue and running a job by hand.

## Make it yours

- **Who you are:** `src/lib/brand.ts` holds the name, tagline, contact email, postal address (printed in email footers when a restaurant has none) and repository link. Only the share image repeats the name and tagline: edit `static/social-preview.svg` to match and render its `.png` again. The landing page prints the tagline as its headline, so check that a longer one still clears the amber disc on a wide screen.
- **Legal pages:** `src/routes/(site)/privacy/+page.svelte` and `terms/+page.svelte` describe what this code stores and sends. They are a starting point to adapt to your business and jurisdiction, not legal advice. Keep them in step with the consent wording on the signup page (`src/routes/(guest)/[slug]/vip/+page.svelte`).
- **Sender address:** `EMAIL_FROM`, on a domain you have verified in Resend. Guest replies go to each restaurant's own reply-to.
- **Guest page colours:** each restaurant picks an ink in its Settings from the set in `src/lib/guest-accent.ts`; the matching email inks are in `src/lib/server/email/templates/layout.ts`.
- **The messages' words:** guest emails in `src/lib/server/email/templates/guest.ts`, texts in `src/lib/server/sms/templates.ts` (each fitted to one SMS segment), and when follow-ups go out in `src/lib/stages.ts`. Gift wording and one-time campaigns are written by owners in the app.
- **The operator's manual** at `/admin/handbook` (`src/lib/components/handbook/`) and the pitch deck at `/pitch` describe the product as it ships; change them with it.

[`docs/architecture.md`](docs/architecture.md) maps the modules, and [`AGENTS.md`](AGENTS.md) holds the rules for changing them.

## License

MIT
