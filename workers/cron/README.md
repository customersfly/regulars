# customersfly-cron

A scheduled Worker that POSTs JSON to the app with a bearer `CRON_SECRET`. Production deploys
it alongside the app; previews have no schedules.

| Schedule     | Endpoint / work                                                                                                  |
| ------------ | ---------------------------------------------------------------------------------------------------------------- |
| `7 * * * *`  | `/api/cron/messages`: reminders, review requests, referral invites and rewards, demo purge, review-count refresh |
| `37 * * * *` | `/api/cron/birthdays`: birthday offers from 9am local time                                                       |
| `* * * * *`  | `/api/cron/broadcasts`: drain one-time campaigns                                                                 |

Expressions are matched literally in `src/index.ts`; change that file and `wrangler.jsonc`
together. Keep triggers in this Worker's config only. The app's origin is the config variable
`CRON_APP_URL`; `CRON_SECRET` is a Worker secret and must match the app's.

## Local test

Start the app at `http://localhost:5173`, then create `workers/cron/.dev.vars` (git-ignored):

```dotenv
CRON_APP_URL="http://localhost:5173"
CRON_SECRET="same value as the app"
```

From `workers/cron`, naming the config (once the app has been built, wrangler otherwise finds the
build's redirect at the repository root and stops):

```sh
npx wrangler dev --config wrangler.jsonc --test-scheduled
```

In another terminal, trigger a configured expression:

```sh
curl "http://localhost:8787/cdn-cgi/handler/scheduled?cron=7+*+*+*+*"
```

Configured providers send real messages. Each response logs the app's run summary; a successful
Worker invocation alone does not mean the job succeeded. Check the app's **Scheduled jobs** card
and logs. See [decisions](../../docs/decisions.md#platform) for the separation and database cost.
