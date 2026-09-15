# Decisions

Short notes on choices where the obvious approach was rejected for a reason that is not visible in
the code. Read the relevant entry before "fixing" something that looks wrong. None of this is final:
the product is early, and an entry should be rewritten or deleted the moment its reason stops
holding. Behaviour belongs in `functional-spec.md`; this file is only the why.

## Platform

**The schedule is a separate Worker.** `@sveltejs/adapter-cloudflare` regenerates the app's Worker
entry on every build and cannot add a `scheduled` export, and `$env/dynamic/private` is only
populated inside the Kit server, so a hand-written entry cannot reach the database either. So
`customersfly-cron` fires three schedules and POSTs to `/api/cron/*` with a bearer `CRON_SECRET`.
Keep `triggers` in the cron Worker's own config: it is an inheritable wrangler key, and at the root
it would attach a live schedule to every preview.

**The Neon project is on the paid Launch plan.** The every-minute broadcast drain keeps the compute
awake around the clock (about 180 CU-hours a month; Free allows 100). In August 2026 the Free
allowance ran out mid-month and every database-backed page returned 500 for a day while nothing
alerted, because the health ring and the admin dashboard both need the database. Do not move it
back. If the bill matters, relax the drain cadence instead, and note that broadcast throughput and
the health thresholds both assume the minute cadence.

**Migrations run in one transaction, so `CREATE INDEX CONCURRENTLY` is unavailable.** drizzle's
migrator wraps every pending migration in one transaction, which is also what keeps a failed deploy
from half-applying. Index migrations are written `IF NOT EXISTS` with a `lock_timeout` fuse that is
reset at the end, so an operator can build a large index concurrently by hand first and the
migration becomes a no-op. `meta.spec.ts` enforces all three. Editing a generated migration is fine
only while nothing that keeps its data has applied it: drizzle records a hash it never reads back.

**A preview reads uploads through to production's bucket.** A preview's database is a Neon branch of
production, so its rows name logo and PDF objects that live only in production's R2 bucket. The
preview binds that bucket a second time as `UPLOADS_FALLBACK`, and `getUpload` in `uploads.ts` falls
through to it on a miss. Writes always go to `UPLOADS`. Cloudflare has no read-only R2 binding, so
`meta.spec.ts` checks the name appears nowhere else and that the preview's `UPLOADS` is the preview
bucket. Syncing buckets was rejected: it is a snapshot, it needs a write credential in CI, and it
copies more production data into the preview, not less.

**Tests run on PGlite, migrated from the same `drizzle/` folder as production.** Nearly every real
defect here has been SQL semantics (partial indexes, `ON CONFLICT` arbiters, MATCH SIMPLE foreign
keys), which a mocked driver cannot fail. PGlite is single-connection, so a race is written out as
its interleaving. PGlite supports transactions and neon-http does not, so `db.transaction` is banned
by a `meta.spec.ts` grep.

**The `server` vitest project shares one module registry per worker** (`isolate: false`), which cut
the suite from 42s to 17s. Every mock lives once in `src/tests/support/`; a per-file `vi.mock` mints
a spy instance that cached modules never call, and one shuffled run once dialled the real Twilio
API. Specs that need `vi.resetModules()` run in the `isolated` project (`src/tests/isolated.ts`).
`meta.spec.ts` enforces both. Reproduce order bugs with `npm test -- --sequence.shuffle.files`.

**A 403 from the hook renders `src/error.html`, not `+error.svelte`.** An `error()` thrown in
`handle` never enters the route tree. The hook stays the only role guard for the admin endpoints and
form actions, and it cannot tell a page GET from an endpoint GET, so narrowing it would expose the
CSV exports. `error.html` copies the branded error page by hand; change both together.

## Sending

**No Twilio webhooks.** Twilio posts form-encoded with no `Origin` header, and SvelteKit's
pre-routing CSRF check rejects exactly that shape in production (not in dev). The only way through is
disabling the check app-wide and re-implementing it in `hooks.server.ts`, which is out of proportion
for now. STOP still works because Twilio's Messaging Service enforces it: a later send fails with
21610, cached as `customer.smsOptedOutAt` and writing no ledger row. The cost is that Twilio
accepting a message is all we learn; carrier drops (30007, 30032) never reach us. Do not point a
status-callback URL at a route that does not exist: it fills the Twilio debugger with 11200s. When
delivery tracking is wanted, do the hooks work and verify `X-Twilio-Signature` on the exempted
paths, tested against the built worker.

**`List-Unsubscribe` yes, `List-Unsubscribe-Post` no.** Same CSRF cause: a provider's one-click POST
has no `Origin` and 403s in production. Providers link to `/unsubscribe` instead, whose own form
POSTs same-origin. Restoring one-click needs the same hooks work as the Twilio webhook.

**The Resend webhook is not blocked by that check** because it posts JSON, and the CSRF check only
looks at form content types. It verifies Svix's HMAC-SHA256 over the raw body with a five-minute
timestamp window and accepts any of the space-separated `v1,` signatures (rotation). Unknown
`email_id`s answer 200: operational mail is outside the ledger, so most events miss.

**Email and SMS opt out independently.** `emailOptedOutAt` is the state every automated email
filters on and nothing sits under it; `smsOptedOutAt` is a cache of Twilio's block list and can be
wrong in either direction. So the signup form may clear the SMS one on a fresh consent but never
the email one, `/unsubscribe` covers email and says to reply STOP for texts, and there is no "stop
texts too" button (it would create a second kind of SMS opt-out with no Twilio entry).

**Re-subscribing needs proof of inbox ownership.** The signup form is public and keyed on an
address, so a re-submission for an opted-out address writes nothing and sends one confirmation whose
tokenised `/resubscribe` link is the only thing that clears the opt-out. That confirmation is the one
guest email with no unsubscribe link and the one not in the `message` ledger (`campaign_id` is
NOT NULL and it belongs to no campaign). Birthdays are fill-once for the same reason: a movable
birthday is a repeatable offer. Phone is never updated from an unverified submission.

**One shared toll-free sender, and `campaign.channels` decides who texts.** Per-restaurant senders
are real work per client and stay Phase 3. Consequences: every SMS template leads with the
restaurant's name, and a guest's STOP silences every restaurant on the number. Spend is capped per
restaurant and globally in `sms/limits.ts`, and tokens are refunded whenever a consume leads to no
Twilio call. A Twilio 429 releases the claim; a timeout stays `failed`, since the POST may have
landed.

**Each follow-up stage has its own channel column and follows only some campaigns.**
`reminder_channels` defaults to email (unprompted, days later, the owner's call) and
`review_channels` to both (follows an order the guest announced). Reminders follow welcome and
birthday; the review request follows welcome alone; broadcast offers get no follow-ups.
`STAGE_CAMPAIGN_TYPES` in `sequence.ts` is the one place, and the audience sentences in the channel
dialogs select on `windows()` so the dialog and the job agree.

**The review request text goes through `/review/{token}`**, a 302 to the Google URL, because a raw
review URL can run past ninety characters and a truncated link is dead. The email links to Google
directly. A 302 rather than 301 so an edited URL takes effect on old messages.

**Guest emails carry the logo at `/{slug}/logo` on the request origin**, never `/logos/<key>` and
never `SITE_URL`. Replacing a logo deletes the old object, so a key URL breaks every email already
delivered; the slug URL serves whatever the logo is today, `no-cache` with a 304 on match. The origin
is per deployment because each deployment binds its own bucket. No logo means an HTML monogram, not a
placeholder image, because clients block images and text survives. Georgia rather than a webfont,
inline styles and tables, and `PALETTE` is a hand-copied hex of the app tokens for the same reason.

## The ledger and the run

**Every offer belongs to a campaign, and every guest send is a `message` row.** `offer.campaignId`
is NOT NULL (each restaurant owns a permanent welcome campaign), so no query carries "or it's the
welcome one". `message.kind` is the stage (`initial`, `reminder`, `review-request`) and
`campaign.type` is why the offer exists; they are different axes. Operational mail (invites, codes,
alerts) is deliberately not in the ledger, which is what lets its three foreign keys be NOT NULL.

**A scheduled send claims its row before calling the provider.** `message_scheduled_send_uq` on
`(offer_id, kind, channel) where kind <> 'initial'` makes winning the insert the right to send, so a
repeated pass never mails twice; the failure mode is a stuck `pending` row, which the stale sweep
settles `failed` and the admin retries. The welcome is exempt because a guest who re-submits really
was mailed twice.

**A broadcast is a `campaign_run`, and the run names the claim.** `message_broadcast_claim_uq` on
`(run_id, customer_id, channel)` is what makes a drain resumable. Keying dedup on the campaign was
tried and is wrong for anything perpetual: a birthday campaign's second year collides with its
first. Rules that came from getting this wrong:

- The audience is frozen at `run.started_at`; guests who sign up mid-drain get the welcome instead.
- `startBroadcast` flips status before consuming the daily send allowance, and compensates back to
  `draft` on refusal, so a double-click does not burn an allowance.
- A provider 429 deletes the claim rather than settling it `failed`: the anti-join tests existence,
  and a `failed` row would exclude that guest forever. It is the one place a claim is unwound.
- A run finishes only when the due query is empty and no `pending` rows remain, settled by a
  `where status = 'running' returning id` compare-and-set.
- A campaign `sending` with no live run but a `done` run had its close crash between two writes
  (neon-http has no transactions): complete the flip, do not start a second run, which would re-send
  an announcement in full. Repairs are counted and logged.
- `stillSending()` re-checks pause and cancel every `STOP_CHECK_EVERY` recipients, which is why the
  UI says stopping prevents further sends rather than promising an instant halt.
- Batch sizes are bound by `DRAIN_DEADLINE_MS` against the minute cadence, not by subrequests (that
  limit was retired). Resend allows 10 requests a second per team; `GAP_MS` is measured between send
  starts.

**A daily automation's run is named by its date** (`campaign_run.run_key`, unique per campaign), so
the second hourly tick of a birthday morning cannot create a second run. `claimDailyRun` returns null
for a finished day and resumes a `running` one; it is deliberately not an option on `ensureRun`,
whose null means the opposite. Guests left un-texted when the SMS budget runs out are lost for the
year, on purpose, but `smsBudgetExhausted` is logged.

**Fanning out is one engine** (`fan-out.ts`). The birthday job was first written beside the drain and
reproduced five run-lifecycle bugs the drain had already fixed. Callers supply who is due, what
offer, which builders (a builder's presence is the channel being on) and whether the run may still
send. Three SMS rules the email path never needed: the spend budget is charged before the claim,
21610 settles `skipped`, and an unusable number settles `skipped` (a recipient with no row is due
forever).

**A retry is the same row, and it never leaves `failed`.** Moving it to `pending` would hand it to the
stale sweep, and the anti-joins test existence not status, so the row must stay put. The
`attempts` compare-and-set is the claim against a double-click; only the lowest-id failed sibling on
one `(offer_id, kind, channel)` is retryable; `provider_id` is overwritten and `delivered_at`/
`clicked_at` cleared so the webhook cannot apply an old attempt's events; and consent, pause and
cancel are re-checked inside the claim's `WHERE`. A cancelled broadcast's rows are never retried.

**The reminder window is three days wide and both stages drain under a budget**
(`SEQUENCE_BUDGET`, `SEQUENCE_DEADLINE_MS`). A fixed page per tick silently aged out four fifths of a
2,000-guest cohort. Review requests go first but may not take more than three quarters of either the
budget or the clock. SMS debt a run cannot pay (a 429, an exhausted restaurant) must leave the query,
not just the send, or it holds the age-ordered page against every younger email. `countAgedOut` is a
rate over a three-hour band, not a ledger, and is surfaced in the run summary, the admin dashboard
and a cooled-down email. The two partial indexes on `offer` exist for this loop; `schema.spec.ts`
plans both queries and fails on a `Sort`.

**A job proves it is alive by writing a row.** A run that never happens writes nothing, and the cron
Worker's own invocation always succeeds, so only the absence of a heartbeat can raise the alarm. Each
job checks another (`WATCHES` in `job-health.ts`, a ring so a fourth job must say where it goes); the
admin dashboard is the trigger when all are down. Alerts are claimed by one `UPDATE`, gated on the
production origin, and a job that has never run never alerts. The birthday threshold is 120 minutes
because its watcher samples at a 60-minute grid; keep that in mind before tuning. What this cannot see
is a dead database, which is the Neon outage above.

**Google review counts are read on a schedule and stored.** `rating` and `userRatingCount` are
metered Enterprise fields, so reading on page view would bill per view. One append-only reading per
restaurant per day; due-ness is "no entry newer than 20 hours" from the readings themselves. A
missing key is a skip, not an error.

## Offers and guests

**An offer is a tracked link, and the click replaced redemption** (August 2026). Messages carry
`/go/{token}`; the click stamps `clicked_at` first-wins and never blocks the redirect. `HEAD` and
prefetch requests skip the stamp; a plain scanner GET counts, accepted for now. Offers never expire,
so `offer_customer_active_uq` is a full unique index: one offer per guest per send, forever, and a
re-drop is a new run. There is no revenue figure anywhere because the order is placed on the
restaurant's site and we never see it.

**In-store redemption is the guest's own tap** (September 2026). `restaurant.redemption` is set at
provisioning and read-only to owners, since changing it changes what every link in every inbox does.
Both doors on the offer page are POSTs (a stamping GET would count scanners); the online form
carries no `use:enhance` because its redirect leaves the origin and `goto()` refuses. The server
sends an age, never an instant, so a skewed phone clock still counts down from the truth. A redeemed
gift is spent, not vacated: the slot is never freed. The review request anchors on
`least(clicked_at, redeemed_at)`, immutable once either exists. A guest is unique per restaurant by
phone as well as email, and a real restaurant's signup screen never shows the token; the message is
the only hand-over.

**A welcome offers several gifts on one offer, and the guest picks one.** Several `offer` rows per
guest is refused by the active-offer index, would triple every counter and send three reminders.
So gifts are `offer_item` rows and the pick is `offer.chosen_item_id`, written by the same
conditional UPDATE that stamps a door, so "picked" and "engaged" stay one fact. A single-gift offer is
not picked at issue. Top-up stops at the pick. Retiring the last active offer is refused inside the
UPDATE itself, and `healEmptyAutomation` on every admin settings save is the way back from the
residual race. The text says how many gifts there are and carries no code: one segment cannot hold
two.

**An offer's online destination belongs to the offer** (`offer_template.ordering_url`, snapshotted
at issue), with the restaurant's URL as a live fallback via `coalesce`. One restaurant-wide deep link
sent every birthday and broadcast offer to the welcome item.

**A partner code is a source on the guest, not a campaign.** `?via={key}` on the same signup URL, so
a mistyped or retired key still signs the guest up; `customer.partner_id` is written on insert only;
a retired key still credits. Making a partner a campaign with its own offer broke "one welcome offer
per guest" as a database invariant.

**The birthday automation ships on, on both channels, carrying the welcome offer's text.** An
automation nobody switches on runs at zero, and a default sentence of ours was clamped mid-word by the
SMS budget. The promo code is not copied. Existing restaurants were not migrated; the settings
self-heal creates a missing birthday campaign as a draft.

**Passwordless sign-in is an emailed code, not a magic link.** Mail scanners fetch links and would
consume a token before the owner clicked. The unknown-address path stays silent (no account
enumeration) and rate limits are ours, since form actions call `auth.api.*` directly and bypass Better
Auth's limiter. No account has a password.

**Administrators are a `user.role` row, never configuration.** An `ADMIN_EMAILS` variable minted
privilege from the public login action and silently undid demotion. Admins are inserted by hand.

**Which restaurants an account reaches is `restaurant_member`, not a column**, hand-written in
`schema.ts` so it can carry foreign keys (Better Auth's generated schema cannot). The owner surface
is `/dashboard/[slug]` and `requireMembership` runs on every load and every action, because a layout
load does not protect a POST to a child action. Admins hold no rows and pass by role; the campaigns
surface has one URL for both.

**Broadcast wall clocks belong to the restaurant.** `datetime-local` strings are parsed in
`restaurant.timezone` on the server, never the browser's or workerd's zone. DST: a gap time keeps the
pre-transition offset, a doubled time takes its first occurrence, and end of day is the next local
midnight minus a millisecond. `$lib/wall-clock.ts` is the one place a zone is handed to Intl.
CSV exports render each date column by what it means: instants as local wall clocks in the offers
export, raw UTC in the customers and leads exports.

**The demo lead keeps the phone it was captured with**, E.164, insert-only. A null says the lead
predates phone collection, and a backfill would attach a later submission's number to an earlier
lead.

**The dev seed proves ownership with a marker campaign** (`type = 'seed-fixture'`, its `body` the
owner's user id). A slug is not proof, and "every owner member of the fixture" describes real people
too. A CHECK on `campaign.type` would have to include the marker.

## Presentation

**The chart palette is shadcn's amber ramp split per mode**: light runs amber-600 to 950, dark runs
amber-300 to 700, because the registry's shared set fails 3:1 on three of ten slots. Contrast is
computed, never eyeballed; light `--chart-1` has a 1% margin. One hue cannot carry a second
categorical series. The review chart plots the gain over the range, not the running total, and a range
whose opening level was never read is refused rather than truncated. A history provider owes
`HISTORY_DAYS + 1` days.

**The downloadable QR is a PNG this repo encodes itself** (`qr-png.ts`): no raster library runs on
workerd. It carries its own four-module quiet zone because a file has no white card behind it; the
on-screen SVG leans on its backing. Size is a constant, since raw scanlines are `width²` bytes.

**The table-card PDF is designed outside the app** and uploaded. The app serves a short prompt for an
AI agent and stores the result. The download endpoints are `no-store` because they name the
restaurant, not an immutable object.

**Guest pages are printed in one of eight measured inks** (`$lib/guest-accent`), never a free colour:
`--primary-ink` sets small text and `guest-accent.spec.ts` computes every ink against the cream.

**Anything that is a picture is pinned to its own palette in both themes**: the table card, the
signup preview, the sign-in art and the pitch deck. A printed object does not repaint itself when the
reader flips the site to dark. There is no ambient decoration (colour pools, dot grids, pinging dots,
scroll reveals) outside the pitch deck; the brand is its paper objects.

**The handbook page has no load and links no restaurant.** It is the page most likely to be opened
while something is broken, and a sample id is a link that dies with that restaurant.
