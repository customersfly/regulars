# customersfly-cron

The schedules, and nothing else. Dispatched on `controller.cron`:

| Schedule     | Endpoint               | What it does                                                         |
| ------------ | ---------------------- | -------------------------------------------------------------------- |
| `7 * * * *`  | `/api/cron/messages`   | Reminders, review requests, the demo purge, the review-count refresh |
| `37 * * * *` | `/api/cron/birthdays`  | Birthday offers for restaurants that have reached their local hour   |
| `* * * * *`  | `/api/cron/broadcasts` | Drains a batch of any sending broadcast                              |

The cron expressions are matched literally in `src/index.ts`, so change them in `wrangler.jsonc` and
there together. An unrecognised expression logs and does nothing. It is a separate Worker because the
SvelteKit adapter cannot add a `scheduled` export; the every-minute schedule is what keeps the Neon
compute awake (see `docs/decisions.md`, "Platform").

## Configuration

| Name                 | Kind                                            |
| -------------------- | ----------------------------------------------- |
| `CRON_TARGET_URL`    | var, in `wrangler.jsonc`                        |
| `CRON_BROADCAST_URL` | var, in `wrangler.jsonc`                        |
| `CRON_BIRTHDAYS_URL` | var, in `wrangler.jsonc`                        |
| `CRON_SECRET`        | secret, set on the Worker; must match the app's |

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

```sh
curl "http://localhost:8787/cdn-cgi/handler/scheduled?cron=7+*+*+*+*"
```

Or call an endpoint directly:

```sh
curl -X POST -H "authorization: Bearer $CRON_SECRET" -H 'content-type: application/json' -d '{}' http://localhost:5173/api/cron/broadcasts
```

Deployed by `.github/workflows/deploy-production.yml`. Previews get no cron.
