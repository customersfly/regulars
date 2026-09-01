# customersfly-cron

The schedules, and nothing else. Three of them, dispatched on `controller.cron`:

| Schedule     | Endpoint               | What it does                                                                  |
| ------------ | ---------------------- | ----------------------------------------------------------------------------- |
| `7 * * * *`  | `/api/cron/messages`   | Reminders, review requests, the demo purge, the review-count refresh          |
| `37 * * * *` | `/api/cron/birthdays`  | Birthday offers, for whichever restaurants have reached their local send hour |
| `* * * * *`  | `/api/cron/broadcasts` | Drains a batch of any broadcast that is sending                               |

The two hourly jobs are half an hour apart deliberately: they used to share one
invocation, and splitting them is what let each have its own wall-clock budget
(see `docs/decisions.md` §25).

The every-minute schedule is what keeps the production database awake: each
call runs a few queries whether or not a broadcast exists, and a minute is well
inside Neon's idle-suspend timeout, so the compute runs 24/7 and the Neon
project has to be on a paid plan. See [docs/decisions.md, "The database never
sleeps, so the Neon project is on a paid plan"](../../docs/decisions.md) before
changing the cadence in either direction.

All the work happens behind those endpoints; this Worker only decides when. The
cron expressions are matched literally in `src/index.ts`, so changing one in
`wrangler.jsonc` means changing it in both places. An unrecognised expression
logs and does nothing on purpose — a fallthrough that ran the hourly sequence
once a minute would be far worse.

It exists as a separate Worker because the app's own Worker cannot have a cron
trigger — `@sveltejs/adapter-cloudflare` regenerates its entry point on every
build and offers no way to add a `scheduled` export. See
[docs/decisions.md, "The schedule is a separate Worker"](../../docs/decisions.md).

Why broadcasts get their own endpoint rather than a branch of the hourly one: a
fresh subrequest budget (the batch size is derived from it) and no way for a
slow broadcast to delay the sequence. See
[docs/decisions.md, "A broadcast is a run, and the run names the claim"](../../docs/decisions.md).

## Configuration

| Name                 | Kind                     | Notes                                             |
| -------------------- | ------------------------ | ------------------------------------------------- |
| `CRON_TARGET_URL`    | var, in `wrangler.jsonc` | The app's hourly sequence endpoint                |
| `CRON_BROADCAST_URL` | var, in `wrangler.jsonc` | The app's broadcast drain endpoint                |
| `CRON_BIRTHDAYS_URL` | var, in `wrangler.jsonc` | The app's birthday endpoint                       |
| `CRON_SECRET`        | secret                   | Must match the value on the `customersfly` Worker |

CI does not pass the secret, so it is set on the Worker directly and lives there
until changed.

## Running it locally

```sh
# workers/cron/.dev.vars  (git-ignored)
CRON_TARGET_URL="http://localhost:5173/api/cron/messages"
CRON_BROADCAST_URL="http://localhost:5173/api/cron/broadcasts"
CRON_BIRTHDAYS_URL="http://localhost:5173/api/cron/birthdays"
CRON_SECRET="…the value from your .env…"
```

```sh
npx wrangler dev --test-scheduled
```

Then fire whichever schedule you want, by its exact expression:

```sh
curl "http://localhost:8787/cdn-cgi/handler/scheduled?cron=7+*+*+*+*"
```

```sh
curl "http://localhost:8787/cdn-cgi/handler/scheduled?cron=37+*+*+*+*"
```

```sh
curl "http://localhost:8787/cdn-cgi/handler/scheduled?cron=*+*+*+*+*"
```

The run summary comes back in the Worker's log line, not in those responses.

To exercise an endpoint without the Worker at all, call it directly:

```sh
curl -X POST -H "authorization: Bearer $CRON_SECRET" -H 'content-type: application/json' -d '{}' http://localhost:5173/api/cron/broadcasts
```

## Deployment

Deployed by `.github/workflows/deploy-production.yml` on push to `main`, from
this directory. Preview deployments deliberately get no cron, so neither
schedule ever runs against a preview database.
