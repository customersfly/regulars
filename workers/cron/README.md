# customersfly-cron

The schedule for the automated message sequence, and nothing else. It wakes up
hourly and POSTs to `/api/cron/messages` on the main app, which does all the
work: reminders, review requests, and the demo purge.

It exists as a separate Worker because the app's own Worker cannot have a cron
trigger — `@sveltejs/adapter-cloudflare` regenerates its entry point on every
build and offers no way to add a `scheduled` export. See
[docs/decisions.md, "The schedule is a separate Worker"](../../docs/decisions.md).

## Configuration

| Name | Kind | Notes |
| --- | --- | --- |
| `CRON_TARGET_URL` | var, in `wrangler.jsonc` | The app's cron endpoint |
| `CRON_SECRET` | secret | Must match the value on the `customersfly` Worker |

Set the secret once per Worker — it is not passed by CI:

```sh
wrangler secret put CRON_SECRET --name customersfly-cron
wrangler secret put CRON_SECRET --name customersfly
```

## Running it locally

```sh
# workers/cron/.dev.vars  (git-ignored)
CRON_TARGET_URL="http://localhost:5173/api/cron/messages"
CRON_SECRET="…the value from your .env…"
```

```sh
npx wrangler dev --test-scheduled
curl "http://localhost:8787/cdn-cgi/handler/scheduled?cron=7+*+*+*+*"
```

The run summary comes back in the Worker's log line, not in that response.

To exercise the endpoint without the Worker at all, call it directly:

```sh
curl -X POST -H "authorization: Bearer $CRON_SECRET" \
     -H 'content-type: application/json' -d '{}' \
     http://localhost:5173/api/cron/messages
```

## Deployment

Deployed by `.github/workflows/deploy-production.yml` on push to `main`, from
this directory. Preview deployments deliberately get no cron, so the sequence
never runs against a preview database.
