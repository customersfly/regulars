# Decision Log

Engineering decisions whose _reasoning_ outlives the diff — the ones where the obvious
approach was rejected for a non-obvious reason, and where a future reader would otherwise
"fix" it back. Behavior belongs in `functional-spec.md`; this is why the code is shaped the
way it is.

Newest last. Each entry: what was decided, what forced it, what it costs, and what would
change the answer.

---

## 1. No Twilio webhooks (no status callback, no inbound handler)

**Decided:** July 2026, with the welcome SMS.

Twilio offers two webhooks we would normally want:

- **Status callback** — delivery updates as they happen: `queued` → `sent` → `delivered`, or
  `undelivered`/`failed` with an error code.
- **Inbound handler** — messages sent _to_ our number: `STOP`, `HELP`, or a guest replying
  with a question.

We use neither, and adding one is not a small change.

### What forces this

Twilio posts server-to-server as `application/x-www-form-urlencoded` with **no `Origin`
header** — there is no browser involved, so there is no origin to send. SvelteKit rejects
precisely that shape. From `internal_respond` in
`node_modules/@sveltejs/kit/src/runtime/server/respond.js`:

```js
const forbidden =
  is_form_content_type(request) &&
  (request.method === 'POST' || ...) &&
  request_origin !== url.origin &&
  (!request_origin || !options.csrf_trusted_origins.includes(request_origin));
```

The `!request_origin` clause is the problem: **a missing origin is treated as hostile**. This
is not only a Twilio problem — it also cost us RFC 8058 one-click unsubscribe (§3), which
shares the same request shape.

Three details make this worse than it first appears.

1. **It runs before routing** — before `reroute`, before the `handle` hook, before SvelteKit
   has resolved which route this is. There is no per-route exemption and no hook early
   enough to intercept it.
2. **`csrf.trustedOrigins` cannot help.** It is an allowlist of origins, and Twilio sends
   none. There is nothing to add to the list. (`csrf.checkOrigin` still exists but is
   deprecated in favour of `trustedOrigins: ['*']`.)
3. **It is skipped in dev** (`if (!__SVELTEKIT_DEV__)`). A webhook endpoint therefore works
   perfectly under `npm run dev` and returns 403 in production — the failure only appears
   after deploy.

The only route through is `csrf: { trustedOrigins: ['*'] }` in `vite.config.ts`, which
disables the check for the **whole application**, plus a hand-written replacement in
`hooks.server.ts` that exempts `/api/twilio/*` and re-implements the framework's logic for
everything else. That converts a framework security control protecting every form in the app
— signup, redeem, login, account, unsubscribe — into code we own and must keep correct
indefinitely. Disproportionate for a feature that currently fires on one demo restaurant.

### What we do instead

**STOP still works — Twilio handles it.** The Messaging Service performs opt-out management
at its own layer: it auto-replies, adds the number to a block list, and blocks later sends.
A subsequent send to that number fails at _create_ time with error **21610**, which we catch
synchronously and cache as `customer.smsOptedOutAt`. Compliance does not depend on the
webhook.

**Delivery is inspectable, not automated.** Every send attempt writes a `message` row.
`message.providerId` stores the Twilio message SID so any send can be looked up in the
Twilio console, and `message.error` records create-time failures. A 21610 is the one
exception: it writes no row at all, because it is an opt-out signal cached to
`customer.smsOptedOutAt`, and parking it in a ledger the admin retries failed sends from
would be a compliance bug rather than a bookkeeping one.

### What it costs

**Twilio accepting a message is not delivery.** Carrier filtering (30007) and unverified
toll-free sender rejection (30032) are `3xxxx` _delivery_ errors that arrive **after** the
API call returns. They never reach us. So a `message` row can read `status = 'sent'` with an
empty `error` for a message a carrier silently dropped — which is exactly the state to
expect while a toll-free number is still pending verification.

We also receive no inbound replies other than the STOP handling above. A guest texting back
a question reaches nobody.

### No status callback is configured

This section previously recorded a status callback URL
(`https://customersfly.com/api/twilio/status`) configured on the Messaging Service and
pointing at an endpoint that does not exist. That is no longer the live state: on 2026-07-28
the account listed **zero** Messaging Services, and the one created that day
(`CustomersFly VIP Offers`, `MG1161fd1f…`) has `status_callback: null` and
`use_inbound_webhook_on_number: true` with the number's own `sms_url` empty. Nothing points
at a missing route.

Keep it that way. A callback set on the service applies to every message through it — it does
not need the per-message `StatusCallback` parameter, which we don't send. Setting that URL
before the endpoint exists reintroduces **error 11200 (HTTP retrieval failure)** against every
message in the Twilio debugger. That is noise rather than breakage — status callbacks are
fire-and-forget and a failing one has no effect on delivery — but it buries real errors. Note
the request would fail with **403, not 404**: the CSRF check above runs before routing, so it
never reaches the missing route.

Resolve the underlying question — whether automated delivery tracking is wanted — only by
doing the `hooks.server.ts` work below, not by pointing a URL at a route that isn't there.

### What would change the answer

**Half of this has now happened and the answer did not change yet.** SMS moved beyond the demo
(§23) and the webhook work was deliberately deferred rather than done alongside it: the cost
below is the same cost, now paid at every restaurant instead of one, and it was weighed against
doubling the size of that change. So this entry stands, but it stands on thinner ice — the next
reason to revisit (delivery rates on the owner dashboard, a support question that needs to know
whether a text arrived, or the volume simply getting large enough that silent carrier drops
matter) should be taken as sufficient rather than argued with. At that point do the
`hooks.server.ts` work properly:

- Disable the built-in check with `trustedOrigins: ['*']` and replicate it in a `handle`
  hook, sequenced first, exempting only `/api/twilio/*`.
- Validate `X-Twilio-Signature` on every exempted endpoint — HMAC-SHA1 over the full URL
  plus sorted POST parameters, keyed with the account **auth token** (not an API key
  secret), compared in constant time. Once CSRF is off for those paths, the signature _is_
  the authentication.
- Test against the built worker, not the dev server: `wrangler dev` runs with
  `__SVELTEKIT_DEV__` false, so the production CSRF behavior is reproducible locally. Also
  re-check that a normal cross-origin form POST still 403s — that is the regression the
  hand-written replacement must not introduce.

---

## 2. Email and SMS opt out independently

**Decided:** July 2026, shortly after §1. This **reverses** the original approach, in which an
email unsubscribe suppressed both channels.

`customer.emailOptedOutAt` governs email only. `customer.smsOptedOutAt` governs texts. Neither
implies the other.

### Why

The first design had an email unsubscribe silence texts too, on the reasoning that
`/unsubscribe` promised to stop messages from the restaurant and offered no channel picker.
That was defensible, but it made the two opt-outs **asymmetric for no principled reason**:
STOP set `smsOptedOutAt` and stopped only texts, while the unsubscribe link stopped
everything. Same product, two different scopes, depending on which mechanism the guest
happened to use.

Routing each channel through its own native mechanism is better on three counts:

1. **It matches how guests behave.** Nobody hunts for an unsubscribe link to stop texts —
   they reply STOP, because every message says to.
2. **STOP is enforced below us.** Twilio's block list stops texts whether our app is
   deployed, healthy, or broken. An email unsubscribe depends on our own code checking a
   column before every send. Putting SMS opt-out on the mechanism that cannot fail is
   strictly more reliable.
3. **It preserves the channel that's worth more.** For a restaurant VIP club the text is the
   higher-value channel, and losing it because a guest tired of email volume is a real cost
   to the restaurant that the guest never asked for.

### What this depends on

**Copy, entirely.** A guest who clicks "unsubscribe" often means "stop contacting me", not
"stop one channel". The split is only honest if the page says what it covers, so
`/unsubscribe` states that it stops emails and tells the reader to reply STOP for texts. If
that line is ever removed, this decision stops being defensible.

Worth knowing: TCPA governs calls and texts, not email, so an email unsubscribe click is a
CAN-SPAM opt-out rather than a TCPA revocation. Revocation guidance leans toward honoring a
request through any reasonable means — which constrains us from _refusing_ a revocation, not
from choosing which affordances to build. Offering STOP as the sole SMS opt-out, and saying
so plainly, is the standard pattern.

### Why there is no "stop texts too" button

An earlier revision put one on `/unsubscribe`, for the guest who wants everything stopped
from one place. It was removed, because it created a **second kind of SMS opt-out**: one
living only in our database, with no matching entry on Twilio's block list.

That distinction is expensive. With it, `smsOptedOutAt` is a state we have to reason about —
whether clearing it on a re-submitted signup form is safe depends on which kind of opt-out it
was. Without it, the column is purely a cache of Twilio's block list: a guest who replied
STOP stays blocked by Twilio regardless of what we store, so the value can be wrong in either
direction without consequence, and the next send simply re-caches it. One mechanism per
channel keeps the column a performance optimization instead of a source of truth.

### What would change the answer

A real preference centre (Phase 2), which replaces two independent opt-outs with one place a
guest can see and manage both — plus per-channel granularity the current pair can't express.

---

## 3. Emails carry `List-Unsubscribe` but not `List-Unsubscribe-Post`

**Decided:** July 2026, after a review found the one-click endpoint was returning 403 in
production.

Guest emails advertise an unsubscribe URL, so providers surface their own unsubscribe
affordance. They do **not** advertise RFC 8058 one-click, so providers link to
`/unsubscribe` rather than POSTing it directly.

### Why

This is §1's constraint biting a second time, in our own code rather than Twilio's.

A one-click POST comes from the mail provider's server: `application/x-www-form-urlencoded`,
no `Origin` header. That is exactly the shape SvelteKit's pre-routing CSRF check rejects, so
advertising one-click produced a button that **403'd every time in production** while
passing in dev, where the check is disabled. Verified against the built worker:

```
POST /unsubscribe  (form-encoded, no Origin)   -> 403 Cross-site POST form submissions are forbidden
POST /unsubscribe  (form-encoded, with Origin) -> 200
```

A working unsubscribe link beats a one-click button that silently fails. Dropping the header
means providers render a link, the guest lands on the confirmation page, and its own form
POSTs same-origin — which passes the check.

### What it costs

RFC 8058 one-click is required of **bulk** senders (Gmail/Yahoo, >5,000 messages/day). We
are nowhere near that, but this becomes a compliance problem if volume grows. It is also
mildly worse UX: one extra click.

### What would change the answer

Approaching bulk-sender volume. Restoring one-click requires the same app-wide CSRF
replacement described in §1 — `trustedOrigins: ['*']` plus a hand-written check in
`hooks.server.ts` exempting `/unsubscribe`. That was rejected here as disproportionate: it
moves a framework control protecting all five form actions into code we own, and the repo
has **no tests**. Note the payoffs compound — doing that work once would restore one-click
_and_ unblock the Twilio webhooks in §1, so weigh them together rather than separately.

Do not re-add `List-Unsubscribe-Post` without doing that work first; on its own it produces a
button that fails 100% of the time, and only in production.

---

## 4. Passwordless sign-in is an emailed code, not a magic link

_Superseded in part by §40, the tracked-ordering-links entry (2026-08): the staff role and its shared password are gone, so no account has a password at all and the emailed code is the only sign-in — the code-not-link reasoning stands._

**Decided:** July 2026, with the first real accounts (roles, owner invitations, staff logins).

Owners and CustomersFly admins sign in by entering their email, receiving a six-digit code, and
typing it in. They have no password — no credential record exists for them at all. Staff are the
exception and keep a shared password, because a shared login has no inbox to send a code to.

### Why not a magic link

A magic link is a single-use token in a URL, consumed by a **GET**. That is the same shape this
repo already documented as unsafe in §3: mail security scanners (Outlook SafeLinks, and most
corporate filters) fetch every link in an incoming message to check it. A scanner that follows
the link **consumes the token before the recipient ever clicks**, and the owner sees "this link
has expired" on a link they never used. We already accommodate this behaviour on `/unsubscribe`,
where GET is deliberately read-only for exactly this reason.

A code has no such failure mode: nothing is consumed by reading the email. It also survives the
common case where mail is read on a phone but the dashboard is open on the restaurant's laptop —
a link signs you in on whichever device opened it, a code signs you in where you're typing.

### What it costs

One extra step for the user, and a login page with two states instead of one. Codes are also
weaker per-character than a token, which is why the plugin's attempt budget matters: three wrong
codes invalidates it, and expiry is ten minutes.

### Two things this decision depends on

**The unknown-email path must stay silent.** Better Auth's `sendVerificationOTP` deliberately
returns success without sending anything when no account exists (`disableSignUp: true`), so the
page shows "check your email" either way. That is what stops the login form becoming a test for
whether a given address is a client. Do not "improve" it into a "no account found" message, and
do not use `checkVerificationOTP` on this page — that one throws `USER_NOT_FOUND` and enumerates.

**Rate limiting is ours.** Better Auth's built-in limiter only runs for requests routed through
its HTTP handler. Our form actions call `auth.api.*` directly and bypass it entirely, so the
`consumeRateLimit` calls in the login actions are the only limit on sending codes. Removing them
does not fall back to a framework default — it removes the limit.

### What would change the answer

Guests ever needing to sign in. This is a staff/owner login at very low volume, where an extra
step costs little; a guest-facing login would weigh the friction differently. Also worth
revisiting if Better Auth adds a scanner-safe link flow (one that requires a confirming POST from
the page rather than consuming on GET), which would remove the objection above.

---

## 5. Administrators are granted in the database, never from configuration

**Decided:** July 2026, immediately after §4, replacing a first draft that read admin addresses
from an `ADMIN_EMAILS` environment variable.

The `user.role` column is the **only** thing that makes someone an administrator. There is no env
var, no allowlist, no bootstrap screen. Admins are inserted by hand — a single row with
`role = 'admin'` and `email_verified = true`, no password and no `account` row, since they sign in
with an emailed code (§4). Owner and staff accounts are created through the admin dashboard.

### Why the env var was removed

It read well — no seed step, self-healing on a fresh database, and it mirrored
`ensureDemoRestaurant()`. Three things were wrong with it.

1. **It granted privilege from an unauthenticated endpoint.** The upsert ran inside the public
   `/login` send-code action, on an address supplied by whoever posted the form. Nothing was
   exploitable as written — you still had to receive the code — but "public request handler that
   can mint an administrator" is a bad shape to keep around while the config it trusts lives
   somewhere as mutable as a deploy variable.
2. **It made demotion silently impossible.** The upsert was
   `on conflict do update set role = 'admin'`, so revoking an admin in the database and forgetting
   the variable meant their next sign-in **restored the role**. The database looked like the
   source of truth and wasn't, with nothing at the database layer to reveal the override.
3. **The convenience it bought was near zero.** Because admins and owners are passwordless (§4),
   creating one is a plain INSERT — no hash to generate, no second row. The env var saved a single
   SQL statement, run once, at the cost of the two problems above.

A dev-only variant (allowlist honoured only when `dev`) was considered and rejected: this repo has
already been bitten twice by auth-adjacent behaviour that differs between dev and production
(§1, §3), and a divergence in _who is an administrator_ is the worst possible place to add a third.

### What it costs

A manual step per database, and a genuine ordering constraint: migrations must be applied before
the first admin can be inserted. Someone who deletes the last admin row locks themselves out of
`/admin` until they insert another — which is the intended property, not a defect.

### What would change the answer

Self-serve restaurant signup (explicitly not the model — functional spec §7), or enough
administrators that provisioning by hand stops being a once-ever action. At that point the answer
is an invite flow owned by existing admins, still writing to the database — not configuration.

---

## 6. Every offer belongs to a campaign, and every send is a row in one ledger

The welcome offer is not a special case in the schema. Each restaurant permanently owns a
system campaign of `type = 'welcome'`, and `offer.campaignId` is **NOT NULL** — there is no
such thing as an offer with no origin. Separately, every message sent to a **guest**, on either
channel, is a row in `message`; the offer table carries no delivery columns at all.

### What forced it

The shape this replaced had `restaurant.offerDescription` as the one offer a restaurant could
ever have, four delivery columns on `offer` (`welcomeSentAt`, `welcomeSmsSentAt`,
`welcomeSmsSid`, `welcomeSmsError`), and no record of a failed send anywhere. Three problems
compounded:

1. **Delivery facts on the offer only fit the welcome offer.** A reminder, a review request
   and a broadcast are all sends about an offer, and each would have wanted its own pair of
   stamp columns. That is a column per message type per channel, forever.
2. **Email had a history and SMS did not.** The stamps recorded that a text was attempted but
   nothing about a second attempt, and an email failure vanished entirely. The two channels
   are the same product promise to a restaurant; recording them differently made "did this
   guest hear from us?" answerable only for email.
3. **A one-offer-per-restaurant column cannot grow into a campaign.** Broadcasts, birthday
   offers and win-backs all issue offers. Bolting `campaignId` on as _nullable_ would have
   meant every future query carrying "…or it's the welcome one" in its WHERE clause.

Making welcome a campaign like any other means broadcast machinery is exercised by the flow
that runs on every signup, rather than by a feature that ships later and is tested less.

### What it costs

A restaurant is only usable once its welcome campaign exists, so creation is a two-step write
with no transaction available (neon-http has no interactive transactions). `ensureWelcomeCampaign`
is therefore an idempotent upsert, used by the admin form, the owner's own edit on the campaigns
page, and the demo self-heal; the admin create action compensates — deleting the restaurant row
and its uploaded logo — if the campaign write fails. A restaurant that cannot issue its welcome offer would 500 every guest
who reached its signup page, which is worse than no restaurant.

The ledger also holds guest PII (the recipient address). `message.customerId` is therefore
**NOT NULL and CASCADE**, so the demo purge erases a guest's messages along with the guest by
construction rather than by remembering to — and because there are no customer-less rows, that
covers the table exhaustively.

### Operational mail stays out of it

Owner invites, sign-in codes and lead alerts are **not** recorded. They were, briefly, and the
argument for removing them is that they are a different kind of thing: one-off actions whose
outcome the person triggering them reads on screen as it happens, rather than automated sends
a restaurant needs an audit trail for. Resend's own log is the better place to look afterwards.

Keeping them out is what lets `restaurantId`, `customerId` and `campaignId` all be NOT NULL,
which is worth more than the rows were: the table means exactly one thing, and no guest-facing
query has to remember to exclude rows with no guest. The cost is that "was this owner ever
successfully invited?" is answered in Resend rather than here, bounded by their retention and
by staying on Resend.

### `kind` is the stage, not the campaign type

`campaign.type` says why an offer exists — welcome, birthday, win-back, broadcast.
`message.kind` says which message in that campaign's sequence a row is:
`'initial' | 'reminder' | 'review-request'`.

They are genuinely different axes, and the temptation is to collapse them. A welcome campaign
sends all three of those about a single offer, so every one of those rows shares a `campaignId`,
an `offerId` and a `campaign.type` — `kind` is the only thing that separates them, and the
cron's "has the reminder gone out yet?" lookup (`message_offer_kind_idx`) is exactly that
question. Collapse them and the reminder either never sends or sends on every run.

The value is `'initial'` rather than `'welcome'` because the first send of a birthday or
broadcast campaign is not a welcome. For the same reason there is no `'broadcast'` kind: a
blast's first message is an `'initial'` one like any other, and `campaign.type` already
records that it was a blast.

### Uniqueness in the ledger: one index, and why it is the right one

Every send is an event, so the ledger's default is no uniqueness at all: a guest who re-submits
the signup form really was emailed twice, and both rows are the truth.

There is exactly one exception, added with the scheduled sequence (§7):

```sql
CREATE UNIQUE INDEX "message_scheduled_send_uq"
  ON "message" ("offer_id","kind","channel") WHERE "kind" <> 'initial';
```

A scheduled send writes its row **before** calling the provider, so winning that insert is what
grants the right to send. That ordering is the whole point: `recordMessage` swallows its errors by
design, so a job that sends first and records second will re-send forever the moment a record
fails. Claiming first converts that into the opposite failure — a stuck `pending` row, a mail that
never went — which is the safer direction and is visible to the admin retry view.

`kind <> 'initial'` is load-bearing twice. It exempts the welcome send, preserving the legitimate
duplicate above. And it keeps the unit of deduplication at **one offer's sequence stage**, which is
what makes this index safe where the two below were not: an offer is a one-shot object, so a
perpetual automation can never collide with its own earlier run. `offer_id` is nullable and
Postgres treats NULLs as distinct, so a future announcement broadcast stays unconstrained.

Note `message_offer_kind_idx` remains despite looking redundant — the unique index is _partial_ and
cannot serve a `kind = 'initial'` lookup, which is what the demo dashboard counts.

A **batch fan-out** will need a second, different constraint — and must not try to reuse the one
above. It has to be resumable: if a broadcast dies at recipient 4,000 of 10,000, the retry must not
mail the first 4,000 again. That is a claim per _recipient per run_, not per offer stage, and
nothing fans out yet, so it is left to whoever builds it. What follows is written down because two
plausible-looking versions of it were tried first, and both were wrong in ways much cheaper to read
about than to rediscover.

1. Keyed on `campaign_id is not null`. Since every offer now belongs to a campaign, this also
   caught welcome messages: a guest re-submitting the signup form collided with their own
   first welcome email, and the row was silently dropped.
2. Keyed on the campaign, restricted to a `kind` value. That fixed the collision but tied
   deduplication to the campaign rather than to the send — and a perpetual automation reuses
   one campaign row forever. A birthday campaign's 2027 run would collide with its own 2026
   row and the guest would simply stop receiving birthday offers. No duplicate, no error,
   just silence discovered a year later.

The second failure is the one to hold onto, because it argues against the obvious repair.
Widening the predicate to admit a new `kind` reintroduces the first failure for that kind;
keying on the campaign reintroduces the second. **The unit of deduplication is one execution
of a fan-out, not the campaign** — only naming the run separates "this run already reached
Alice" from "Alice has been reached before". A one-shot broadcast can use any constant for
that name; a perpetual automation needs the run's date.

Whatever names the run, the guarantee is only as strong as the discipline to set it. The
airtight alternative is a dedicated claim table, where inserting the row _is_ the claim and
cannot be skipped. That was weighed against keeping a single ledger and the ledger won, but
the choice is worth re-opening when the fan-out is actually built — that is the point at
which the cost of getting it wrong stops being hypothetical.

### What would change the answer

Nothing short of dropping campaigns as a product concept. If per-message-type stamp columns
ever look tempting again, the question to ask is what the second channel and the second
attempt look like — that is what these columns could not express.

---

## 7. The schedule is a separate Worker calling an HTTP endpoint

**Decided:** July 2026, with the reminder and review-request sequence.

The automated sequence needs a clock. Cloudflare Workers has one built in — a cron trigger
invoking a `scheduled()` handler — and we do not use it on the app's own Worker. Instead a second,
near-empty Worker (`customersfly-cron`) wakes hourly and POSTs to `/api/cron/messages`, which does
all the work.

### What forces this

`@sveltejs/adapter-cloudflare` generates the Worker entry point, and its whole option surface is
`config`, `fallback`, `routes` and `platformProxy`. None of them add an export. Worse, the adapter
takes whatever wrangler's `main` points at and **deletes and rewrites it on every build**
(`builder.rimraf(worker_dest)` immediately before copying its own template in), so the usual trick —
point `main` at a hand-written entry that re-exports the SvelteKit worker and adds `scheduled` —
does not survive a single `npm run build`.

Writing that entry _outside_ the adapter's path fails for a second, subtler reason.
`$env/dynamic/private` is not process env: it is a module the SvelteKit runtime populates during
`Server.init()`. `src/lib/server/db` reads `DATABASE_URL` from it **at import time** and throws when
it is missing. Code reached from a hand-written entry rather than through the Kit server bundle
would therefore fail on import, before any handler ran.

### What we do instead

An ordinary `+server.ts` route, authenticated by a plain API key in an `Authorization: Bearer`
header, and a Worker whose entire body is one `fetch()`. The endpoint runs inside the normal
SvelteKit request lifecycle, so env, database and bindings all work exactly as they do everywhere
else in the app — which is the real prize, not the HTTP hop.

A **service binding** between the two Workers was considered. It would keep the call off the public
internet, but the route stays publicly reachable either way and so needs its own credential
regardless; the binding would add configuration to both sides and remove nothing.

The cron lives in `workers/cron/wrangler.jsonc` and deliberately **not** in the app's own config:
`triggers` is one of wrangler's inheritable keys, so a cron declared at the top level would also
attach itself to every PR preview Worker, pointing a live schedule at preview databases.

### What it costs

A second deployable, with its own deploy step and its own copy of the shared key. The app's
`wrangler.jsonc` no longer tells the whole story of what runs — hence the note in AGENTS.md.

Preview deployments get no cron at all. That is the right default, but it means the sequence cannot
be exercised on a preview: end-to-end verification is local (`wrangler dev --test-scheduled`, or
curling the endpoint directly) or production.

And the schedule is now a network call that can fail on its own. A failed trigger is visible only in
the cron Worker's logs, which is why it logs the endpoint's run summary rather than discarding it.

### What would change the answer

The adapter gaining a supported hook for extra Worker exports — at which point the endpoint can stay
and the second Worker simply goes away, since the endpoint is the part that does the work. Or a move
to Cloudflare Queues, which would want a different shape entirely.

---

## 8. The Resend webhook verifies a signature; the Twilio constraint does not apply to it

**Decided:** July 2026, with the scheduled sequence.

`/api/resend` ingests delivery and click events. It verifies Svix's signature — the scheme Resend
signs with — using WebCrypto, hand-written rather than pulled in as a dependency: it is one
HMAC-SHA256 and a timestamp comparison, and the repo's runtime dependencies are worth keeping at
two.

### First: this does not contradict §1, and the reason matters

§1 concluded that adding a Twilio webhook is not a small change, because SvelteKit's pre-routing
CSRF check rejects server-to-server POSTs with no `Origin` header. It is easy to read that as
"webhooks are hard here" and give up on this one. That reading is wrong, and the difference is one
line of framework code:

```js
const forbidden =
  is_form_content_type(request) &&      // ← first conjunct
  (request.method === 'POST' || ...) &&
  request_origin !== url.origin && ...
```

`is_form_content_type` covers exactly `application/x-www-form-urlencoded`, `multipart/form-data`,
`text/plain` and SvelteKit's own binary form type. Twilio posts form-encoded and is caught.
**Resend posts JSON and is never evaluated at all.** §1 is about form encoding, not about webhooks
as a category, and none of its machinery is needed here.

Confirmed against the built worker, where `__SVELTEKIT_DEV__` is false and production behaviour
reproduces — same route, same missing `Origin`:

| `content-type`                      | Result                                             |
| ----------------------------------- | -------------------------------------------------- |
| `application/json`                  | 200                                                |
| `application/x-www-form-urlencoded` | 403 Cross-site POST form submissions are forbidden |

The corollary is what forces the rest of this entry: because the CSRF check never fires, it is also
not protecting this route. Nothing is, except what the handler checks itself.

### Why a signature and not a key in a header

Because we do not make this request. Sending mail is _our_ call to Resend, so `RESEND_API_KEY` goes
in a header we compose. A webhook is Resend calling _us_: we are the server, and the only thing we
configure in advance is the URL. Resend's webhook API accepts exactly `endpoint` and `events` —
there is no field for custom headers, so `Authorization: Bearer …` is not available at any price.
(Svix supports per-endpoint headers at its own API level; Resend does not expose that.)

That leaves recognising the caller after the fact, which is what the signature is for.

An earlier version of this endpoint instead put an unguessable secret in the URL path
(`/api/resend/<secret>`). It worked, but a credential in a URL is a bad shape: it lives in Resend's
dashboard config, leaks through any log that records full paths, cannot be rotated without editing
it in two places, and offers no replay protection at all. The signature costs about twenty-five
lines and removes every one of those problems.

### How it works, and the parts that are easy to get wrong

Resend sends `svix-id`, `svix-timestamp` and `svix-signature`. We HMAC-SHA256 over
`${svix-id}.${svix-timestamp}.${raw body}` with the base64-decoded portion of the `whsec_` secret,
and compare against the header.

Three details are load-bearing:

- **The body must be the raw text.** The signature covers exact bytes, so reading the request as
  JSON and re-serialising it changes them and the check fails for entirely the wrong reason. The
  handler reads `await request.text()` and parses afterwards.
- **The timestamp window is the replay protection.** A signature alone stays valid forever; without
  a window, a captured request could be posted back at any point. Five minutes, matching Svix's own
  libraries.
- **`svix-signature` can carry several signatures**, space-delimited and each prefixed `v1,`. More
  than one appears while a signing secret is being rotated, and any match is valid. Handling only
  the first would break silently, but only during a rotation.

### What it costs

The signing secret is shown once, when the webhook endpoint is created in Resend's dashboard, and
must be set as a Worker secret by hand. Losing it means creating a new endpoint.

Verification also means a wrongly-configured secret produces total silence rather than obvious
breakage: every event 401s, nothing is recorded, and the ledger simply never gains a `deliveredAt`.
That failure looks exactly like "no webhook configured".

Unmatched `email_id`s still answer 200 without writing or logging — that is the _common_ case, not
an error, because operational mail is deliberately outside the ledger (§6), so every invite and
sign-in code Resend reports on will miss. A non-200 would make Svix retry it for hours.

### What would change the answer

Little. If Resend ever supports custom headers, a bearer key would be simpler and equally sound, but
there is no reason to migrate. If the payload ever drives something consequential — money, consent,
record creation rather than annotation — the timestamp window should tighten and the handler should
start treating unknown ids as suspicious rather than routine.

---

## 9. Google review counts are read on a schedule and stored, never on page load

**Decided:** July 2026, with the owner dashboard.

The owner dashboard reports how many Google reviews a restaurant has gained since starting.
Those figures come from the Places API, refreshed once a day by the scheduled run and written to
`review_count_entry`. The dashboard only ever reads that table.

### What forces this

`rating` and `userRatingCount` are **Enterprise-tier** fields in Places API (New). Every request
carrying them is metered. A dashboard that fetched them while rendering would bill a request per
page view — an owner refreshing their numbers on a slow afternoon would be spending money each
time, and the figure would not even be more current, because Google's own counts lag.

Reading on a schedule inverts that: cost becomes a function of how many restaurants exist, not of
how often anyone looks.

### What we do instead

One reading per restaurant per day, taken at the end of the existing cron run. Readings are
**append-only**: the first is that restaurant's baseline, the latest is its current count, and
net-new is the difference. Nothing is ever updated in place, so the history stays intact.

Which restaurants are due is derived from the readings themselves — "no entry newer than 20
hours" — rather than from a `lastRefreshedAt` column. The entry table already records exactly
when we last looked; a second place to write that down is a second place for it to disagree.
Twenty rather than twenty-four because the cron runs hourly: at exactly 24 a restaurant refreshed
at 09:07 would miss its slot the next day and drift an hour daily through the schedule.

Paused restaurants are skipped. Pausing means stop spending on this client, and this spends.

**A missing key is not an error.** `refreshReviewCounts` returns `skipped: true` and the run
carries on. This is deliberately unlike the `isEmailConfigured` check that gates the sends, which
_is_ fatal — because claiming a send with no provider marks every due offer failed and poisons the
ledger. Nothing equivalent happens here: no key simply means no reading today, and taking the
message sequence down over it would be a far worse outcome than a stale number.

### What it costs

Figures are as of the last refresh, not live. An owner watching a review land on Google will not
see the count move until the next day.

Every restaurant that already had a place ID gets its baseline on the day this ships, so "net new
since launch" really means "since we started counting". There is no way to recover a true
historical baseline — the Places API only ever reports the total right now. The dashboard says
"tracking since {date}" rather than showing a misleading `+0`.

A restaurant whose listing is merged or removed will fail every 20 hours indefinitely, consuming a
little budget and showing up only in the cron log. The fix, if it ever bites, is a failure-streak
column — speculative today.

Cost scales with client count: one call per restaurant per day. The `places:refresh:global` cap of
1000/day is the backstop against a runaway (if the insert failed, every restaurant would stay
perpetually due), and it is the one number not to raise without saying why.

At `BATCH = 25` and an hourly cron the job cannot spend more than 600 calls a day regardless, so
the cap is currently headroom rather than a live brake — the batch size is the real limiter, and
also the ceiling on how many restaurants can be covered in a day. Raise `BATCH` before assuming
more than 600 clients get a daily reading.

### What would change the answer

Google exposing review counts in a cheaper tier, or a client wanting genuinely live figures badly
enough to pay per view. Neither is close.

---

## 10. Staff passwords are set through Better Auth's internals, not its admin plugin

_Superseded by §40, the tracked-ordering-links entry (2026-08): staff redemption and the shared staff login were removed outright, and with them `issueStaffCredential` and Better Auth's password sign-in._

**Decided:** July 2026, when owners gained the ability to rotate their own staff password.

`issueStaffCredential` in `src/lib/server/staff.ts` creates and rotates the shared staff login by
calling `auth.$context.internalAdapter` directly — `updatePassword`, `createAccount`,
`deleteUserSessions` — rather than `auth.api.setUserPassword` and `auth.api.revokeUserSessions`.
**Authorization becomes the caller's responsibility**, and both call sites establish it before
calling: `/admin` through the admin guard, `/dashboard` through `requireMembership` on the slug in
its own URL. The owner's action calls that guard itself rather than trusting the page around it —
a POST to a form action runs no parent layout load. See §15.

### What forces this

Spec §3 says owners rotate their own staff password. The admin plugin cannot express that, and
the two ways of trying are both wrong.

**Omitting the request headers does not work.** `setUserPassword` and `revokeUserSessions` are
both declared `use: [adminMiddleware]`, and that middleware is:

```js
const adminMiddleware = createAuthMiddleware(async (ctx) => {
  const session = await getAuthoritativeSessionFromCtx(ctx);
  if (!session) throw APIError.fromStatus('UNAUTHORIZED');
  return { session };
});
```

No headers means no session means 401. Note this is _not_ the case the owner-invite comment
warns about: `createUser` carries no such middleware and does its own
`if (!session && (ctx.request || ctx.headers)) throw`, which genuinely does skip every check when
called with no headers at all. That warning is specific to `createUser` and still stands.

**Granting `owner` a narrow permission is far worse.** Better Auth's permission check is:

```js
const roles = (input.role || input.options?.defaultRole || 'user').split(',');
for (const role of roles) if (acRoles[role]?.authorize(input.permissions)?.success) return true;
```

It reads the **caller's** role and never looks at the user being targeted, and these endpoints are
mounted publicly at `/api/auth/admin/*`. So `owner: defaultAc.newRole({ user: ['set-password'] })`
would let any signed-in owner POST `/api/auth/admin/set-user-password` with a CustomersFly
**admin's** user id and put a password on an account that deliberately has none — a full takeover
of the account that provisions every restaurant. `ROLES` must stay as it is.

### What we do instead

The same internal calls the plugin's own handler makes once its permission check has passed, with
our own authorization in front. Ours is in one respect stricter than the plugin's: it is scoped to
a specific restaurant, which the plugin has no concept of.

The restaurant id on the owner path used to come from `locals.user.restaurantId` and never from
the request, and that absence _was_ the security argument: there was nothing in a form for a
crafted post to point at another restaurant.

That argument is gone. An owner may now hold several restaurants, so they have to say which one,
and the id arrives in the URL where anyone can type anything. It is replaced by an explicit check:
`requireMembership` looks the pair up in `restaurant_member` on **every** loader and **every**
action — the id is untrusted input, and the lookup is what makes it safe rather than its
unreachability. A layout load does not cover a POST to a child action, so each action calls it
directly. See §15.

### What it costs

`internalAdapter` is semi-internal API. A Better Auth major could rename these methods. The
mitigation is that it is a **typed** interface, so a signature change fails `npm run check` rather
than breaking quietly at runtime, and all of it is confined to one function.

There is also now one behaviour worth knowing: rotation deletes every session for the staff user,
so every device signed in with the old password is signed out. That is the point — a rotation
prompted by staff turnover that left the departing person signed in would achieve nothing — but it
means an owner rotating the password mid-service signs out the tablet at the till.

### The contract did move once: 1.7 keys accounts on an issuer

**August 2026.** The prediction above came true, in a minor. Better Auth 1.7 recognises an
account by the pair `(issuer, accountId)` rather than `(providerId, accountId)` — the issuer being
the authority that vouches for the identifier, so two provider configurations against one IdP
share a key — and it added a required `account.issuer` column with a unique index over the pair.
The typed interface did its job only halfway: `createUser` gained a required argument and failed
`npm run check`, but `createAccount` takes a partial and accepted the missing field without a
word, and `updatePassword`'s new `issuer` predicate reached the drizzle adapter as a column it had
no name for and came out as `and  = $5`. The suite caught that one, in CI, and the deploy stopped —
which is what the tests are in the deploy workflow for.

Three things follow, and each is where a future reader will be tempted:

- **The issuer is `createLocalAccountIssuer('credential')`, imported, never the literal.** It is
  the value the sign-in route and `updatePassword` select on, and an account written with any
  other value is created without complaint and then never matches — the login fails as "wrong
  password" with nothing to say why. `staff.spec.ts` now signs in with the password it just
  issued, precisely so the writer and the reader are checked against each other; a spelled-out
  string would pass every test the moment both sides agreed on the wrong one.
- **Migration 0026 backfills only `provider_id = 'credential'`, and only to `local:credential`.**
  The upgrade guide is explicit that an issuer is _chosen_ per provider, never derived, and this
  app has never configured a provider other than the credential one (auth.ts enables no social
  login). So the backfill names the one case it knows and lets `SET NOT NULL` fail loudly on any
  row it does not — a `'local:' || provider_id` that "handles everything" would silently mint an
  issuer for a row nobody has thought about.
- **The `account` model is Better Auth's, and its columns move with the package.** A dependency
  bump that crosses a Better Auth minor is a schema change until proven otherwise: read the
  release's breaking-changes list before merging the lockfile, and expect a migration.

### What would change the answer

Better Auth growing per-resource authorization, or the staff credential becoming per-person
accounts rather than one shared login, at which point none of this shape survives anyway.

---

## 11. A broadcast is a run, and the run names the claim

_Superseded in part by §40, the tracked-ordering-links entry (2026-08): offers no longer expire or exclude their holders — `offer_customer_active_uq` is now a full unique index on `(customer_id, coalesce(run_id, campaign_id))` and the audience query's live-offer exclusion is gone; the run-names-the-claim machinery stands._

**Decided:** July 2026, building broadcast campaigns — the fan-out §6 deferred.

A `campaign_run` row is one execution of a fan-out. `message.runId` points at it, and a partial
unique index on `(run_id, customer_id, channel)` is the claim: winning that insert is what grants
the right to mail somebody. A drain that dies at recipient 4,000 of 10,000 resumes without mailing
the first 4,000 again.

This closes the question §6 ends on, and the answer went the other way from what §6 expected.

### Why the ledger keeps the claim, and not a dedicated claim table

§6 called a separate claim table "airtight" and asked for the choice to be re-opened here. Re-opened,
the ledger still wins.

The airtightness is narrower than it reads. A claim table stops you **mis-writing** a claim — the
key is NOT NULL, so it cannot be omitted. It does nothing about **skipping** the claim, which is the
failure that actually matters: a future code path that sends without claiming at all is equally
possible either way. That gap is already closed at compile time, because `runId: string` is required
in `BroadcastClaim` and exactly one function writes it.

Against that: a claim table costs a second write per recipient, and subrequests are the scarce
resource in this drain (see the arithmetic below). It also creates a second answer to "did we mail
Alice?", which is the precise divergence §6 exists to prevent, plus a new state to explain — a claim
with no message row. And `message` is what the Resend webhook correlates against and what spec §7's
failed-send view reads; a claim table would have to be joined into both.

What the ledger _was_ missing is a referential guarantee, and that comes free:

```sql
ALTER TABLE campaign_run ADD CONSTRAINT campaign_run_id_campaign_uq UNIQUE (id, campaign_id);
ALTER TABLE message ADD CONSTRAINT message_run_campaign_fk
  FOREIGN KEY (run_id, campaign_id) REFERENCES campaign_run (id, campaign_id);
```

MATCH SIMPLE semantics mean the constraint is not enforced at all while `run_id` is null — every
welcome, reminder, review-request and SMS row — and fully enforced the moment a run is named. A
broadcast row can never cite a run belonging to a different campaign. A claim table would not have
caught that class of bug either.

### Why the run is its own table

Because §6's second rejected design was keying on the campaign, and the reason it failed is
structural: a perpetual automation reuses one campaign row forever, so a birthday campaign's 2027
run collides with its 2026 row and the guest silently stops receiving anything. Only naming the
_execution_ separates "this run already reached Alice" from "Alice has been reached before". A
one-shot broadcast could have used a constant, but a table costs nothing extra and is what lets the
same mechanism carry birthday and win-back later, one run per day.

### The index predicate is about size, not correctness

```sql
CREATE UNIQUE INDEX message_broadcast_claim_uq
  ON message (run_id, customer_id, channel) WHERE run_id IS NOT NULL;
```

NULLs are already distinct in a btree unique index, so dropping the predicate would behave
identically. It earns its place by keeping the index off every non-broadcast row, which is most of
the table. Anyone who "simplifies" it away believing it does correctness work has misread it — and
anyone who _widens_ it should re-read §6, where widening a predicate is exactly what went wrong twice.

### The active-offer index keys on the send, not the campaign

`offer_customer_active_uq` is `(customer_id, coalesce(run_id, campaign_id)) WHERE redeemed_at is null`
— one unredeemed offer per customer **per send**.

It was originally keyed on the campaign, which works for a one-shot broadcast and is fatal for
anything recurring. A campaign row is permanent and reused: a birthday campaign's 2027 run would
collide with its own unredeemed 2026 offer, and the guest would silently receive nothing. Worse, the
drain's adopt path would hand back that year-old row and mail an expired code. Keying on the run —
the same `campaign_run` the claim already names — gives each execution its own slot. The welcome
offer has no run, falls back to the campaign, and keeps exactly the guarantee it always had.

The predicate stays `redeemed_at is null` and says nothing about expiry, because **it cannot**. A
partial index predicate must be IMMUTABLE and `now()` is not; `expires_at > now()` is rejected
outright with 42P17. That is not a Postgres quirk to work around: a partial index is a physical
structure whose membership is decided when a row is written, and a predicate that changed its answer
over time would leave the index silently disagreeing with its own definition.

### Whether a guest may hold several live codes is a policy, and lives in the audience query

The index above deliberately does not answer it. It cannot see expiry, and its only available answer
is a hard insert failure — a blunt instrument for a question that deserves nuance.

So an **offer drop skips guests who already hold an unredeemed, unexpired offer** (`audienceWhere` in
`broadcasts.ts`). Someone holding a live offer already has a reason to come in, so a second code is
waste; once it expires unused they become reachable again. An **announcement skips the exclusion
entirely** — it issues nothing, so there is nothing to stack and no reason to narrow who hears the
news.

The exclusion is measured against the run's start, not the clock. With `now()` there, an offer
expiring mid-drain would quietly add its holder to a run already in progress: the audience would grow
while it sent and `plannedRecipients` would understate it. Anchoring to the freeze keeps the whole
audience a pure function of `run.started_at`, which is the entire point of freezing it. The planned
count is measured by the same rule the drain sends by, in both the start path and the self-heal path
— a denominator counted differently from the audience is just a wrong number on a progress bar.

A consequence worth stating plainly: a guest **can** now hold more than one live offer, if a
restaurant sends offers from two campaigns close together, since the exclusion is checked when a run
starts rather than continuously. The daily send limit bounds how often that can happen. If it ever
needs to be airtight, the answer is a written `closed_at` column rather than a cleverer index — that
would be immutable, and could then carry the rule in the database.

**A run's own offers never exclude their holder from that run** (`exemptRunId`). The drain mints an
offer _before_ it claims the send, so from the second tick onward a run keeps meeting offers it
minted itself. Left in, the rule eats its own tail: a recipient whose claim was given back — a 429
refund, a crash between the mint and the claim — is dropped from the audience by the very offer that
was cut for them, so the orphan is never adopted, the run closes a recipient short, and that guest is
blocked from offer drops until it expires. The refund is only half a refund without this; see "A 429
refunds the claim". The exemption is deliberately narrow — one run id, checked as `run_id is
distinct from :run` rather than `<>`, since `run_id` is null on every welcome and VIP offer and a
bare `<>` would answer NULL and quietly let a guest holding a live welcome code be mailed a second
one.

### The audience is frozen at the run's start

The batch query bounds the audience with `customer.created_at <= run.started_at`. That gives
snapshot semantics with no snapshot table: guests who sign up mid-drain are not swept into a
broadcast they were never counted in, `plannedRecipients` stays a true denominator, and the run has
a defined terminating set. They get the welcome sequence instead, which is the right message for
someone who joined ten minutes ago.

### The numbers, and where they come from

The binding constraint is `DRAIN_DEADLINE_MS` against the one-minute cron interval, then Resend's
rate limit. CPU is not one and nobody should tune for it: the per-recipient work is string
concatenation, on the order of 160ms against a 30s budget.

> **Re-derived 2026-08, and the premise had died.** This section used to open on "Cloudflare's ~1000
> subrequests per invocation", a limit Cloudflare retired in February 2026 — the paid-plan default
> is 10,000, raisable to 10M via a `limits` block this repo does not set. Every batch size below was
> derived from that ceiling. The re-derivation against the wall clock is what follows; it changed
> one of the three values and none of the others, which is luck and is written down as luck.

The unit is time, and it is measured: a full batch of ~110 took **~29s** against a real provider,
so **~264ms a recipient** — the Resend round trip, not `GAP_MS`. The provider paces this; the gap
is insurance for the day it does not.

```
per email recipient   ~264 ms   (measured)
per both-channels     ~528 ms   (two pacing slots, two provider calls)

BATCH 100             100 x 0.264 = 26.4 s   of DRAIN_DEADLINE_MS 45 s
BATCH_BOTH 45          45 x 0.528 = 23.8 s   the same wall clock, which is the point
two runs, one deadline  2 x 26.4  = 52.8 s   over 45 s, so run two gets ~70 of its 100

a loaded tick delivers ~170 recipients, not 200
```

**`BATCH` stays at 100, for a different reason than it was set.** One run spends 26 of 45 seconds —
the third in hand `DRAIN_DEADLINE_MS` already claims, arrived at from the other direction. The dead
ceiling unlocks nothing: a bigger batch spends the same 45 seconds and takes them from the second
restaurant's run, which is the failure `MAX_RUNS_PER_TICK` exists to prevent. The lever, if
throughput is ever wanted, is the deadline against the 60-second interval, and 45 of 60 is thin.

**`BATCH_SMS_ONLY` rose from 70 to 100**, the one value the correction changed. Its missing 30 was
pure subrequest residue — a text costs ~6 subrequests against email's ~4 — and by time a text-only
recipient is the same shape as an email one: one pacing slot, one provider call. The caveat is real
and is recorded on the constant: the ~264ms figure is _measured for Resend_ and **no Twilio latency
has ever been measured here**. If Twilio's round trip is nearer 500ms, a text-only tick truncates at
the deadline and resumes — designed behaviour, not breakage, but it would mean the number quotes an
optimism it has not earned. `sendSms` now logs its own duration so the next person can settle it
from production rather than from shape.

**`MAX_RUNS_PER_TICK` stays at 2, and its stated reason was wrong twice over.** It said one run per
tick would let `BATCH` roughly double "since it is subrequest-bound": the batch is deadline-bound,
and one run already spends most of the deadline, so a single campaign would finish somewhat faster
rather than twice as fast. What two actually buys is that a second restaurant's send _starts_.

**Resend's limit is 10 requests/second per team** — fixed per team rather than per plan, and raised
by request for trusted senders. An earlier version of this paced at 1.67/s against a figure of
"about 2/s" carried over from a stale comment in `sequence.ts`. It was wrong, and cost a five-fold
slowdown for nothing. Check the number before trusting it again.

`GAP_MS = 125` is a ceiling of 8/s, and it is measured between send **starts**, not as a sleep
after each send. That distinction is load-bearing in both directions. A Resend round trip is
~265ms, so sequential awaits already pace near 4/s unaided — a post-send sleep would simply add to
that, making batches slower without making them safer. And on a day the provider is fast, only
start-to-start spacing actually holds a ceiling at all.

Throughput is therefore set by the cron interval, which is why the trigger is every minute rather
than every two: **6,000/hour for one campaign** (100 a tick), and **~10,200/hour across two** — not
12,000, because the two runs share one 45-second deadline and the second gets roughly 70. A
2,000-guest list finishes in about twenty minutes on its own, a 500-guest one in five.

Worth knowing about the plan, separately from the rate limit: Resend's free tier allows **100 emails
a day**, which no amount of pacing works around — broadcasts need a paid plan to function at all,
and the paid plans are what remove the daily cap rather than what raise the per-second rate.

### Stopping is asked repeatedly, not once per batch

The batch is chosen at the top of a tick, but pausing a restaurant and cancelling a broadcast are
both things somebody does _while_ mail is moving, and both expect to take effect now. An early
version re-read only `restaurant.pausedAt`, once, before the loop — so cancelling a send did nothing
until the batch ran out, and the confirmation dialog's promise that "nobody else will be emailed"
was false for up to a hundred more guests.

`stillSending()` now answers pause and cancel together in one query — campaign still `sending`, run
still `running`, restaurant not paused — because from the sender's point of view they are the same
question. It runs before the loop and every `STOP_CHECK_EVERY` recipients, which bounds how many
more people can be reached after a stop to that many, for one query per that many sends.

Per-recipient checking would be exact, and costs a query per send — that is the whole subrequest
budget spent on asking permission. Twenty is the compromise, and it is why the UI says stopping
prevents further sends rather than promising an instant halt.

### The compare-and-set comes before the rate limit, not after

`startBroadcast` flips the campaign's status first and only then consumes the day's send allowance.
The reverse order looks more natural — reject early, write nothing — and is wrong: two submits of
the same broadcast (a double-click, two tabs) both read the same startable status, both spend a
token, and only one wins the flip. The loser burns one of the day's sends on a broadcast that
never started.

Ordering it this way means a rate-limited start has already written the status, so it needs a
compensating update back to `draft`. neon-http has no interactive transactions, so a compensating
write is the tool available — the same shape `ensureWelcomeCampaign` uses for its orphaned template.
Paying one extra write on the rare rejection is better than silently eating an allowance on the
common double-click.

### A 429 refunds the claim

`sendEmail` reports `rateLimited` separately from a generic failure, and the drain **deletes** the
claim row rather than settling it. Nothing was sent, so the recipient must come back next tick — and
a `failed` row would exclude them forever, because the anti-join tests existence, not status. Without
this, blasting at Resend's ceiling while the hourly sequence overlaps drops recipients permanently
and silently. It is the one place a claim is ever unwound.

The claim is unwound; **the offer is not**, and that is deliberate. An offer drop mints before it
claims, so a refused recipient is left holding a live code nobody told them about — which the next
tick adopts rather than re-mints (`ensureOffer`), keeping one code per guest per run however many
times the limit refuses them. That adoption only works because the audience exempts the run's own
offers; without the exemption the refund gives back the claim while the orphan quietly does the
excluding instead, and the run can close on the very tick it was rate-limited, reporting
`rateLimited` and `finished` together. See "Whether a guest may hold several live codes is a
policy". A caller that writes its own fan-out owes one of the two: exempt the run, or do not exclude
offer holders at all (the birthday job takes the second route).

An orphan can also **die waiting**: a fixed `offer_ends_at` passes while the limit — or a pause —
holds the batch. At that point nobody can win. The dead orphan blocks a replacement, because
`offer_customer_active_uq` cannot see expiry, and a fresh mint would be stamped just as dead. So
`ensureOffer` throws `OfferWindowClosed` and the engine settles that recipient `failed` instead of
counting an error. The distinction is load-bearing: an error writes no row, a recipient with no row
is due again next tick, and a run with a permanently-due recipient never closes — it would sit in
`sending` and error once a minute until someone noticed. `failed` is terminal: it drains the run,
and it surfaces the casualty on the admin retry worklist, where the cited dead offer greys the
button rather than resending a dead code. The same throw covers a guest the window closed on before
their first mint — mailing a code that is expired on arrival is not a send, it is a complaint.

### Completion needs an empty batch _and_ nothing in flight

A run is finished only when the due query returns nothing **and** no `pending` rows remain, settled
by `update ... where status = 'running' returning id` so two concurrent drains cannot both finalize.
Checking only for an empty batch lets drain A mark the run done while drain B's claimed rows are
still mid-send; if B then dies, the run reads `done` with guests never mailed. A sweep turns
`pending` rows older than 15 minutes into `failed`, which is what lets a run whose Worker died
complete at all, and puts the casualties in the admin's retry view instead of hiding them.

### The repair path completes a crashed flip rather than re-running

Closing a broadcast is two writes that cannot share a transaction (neon-http): the CAS that marks
the run `done`, then the campaign's flip to `sent`. A Worker dying between them leaves a campaign
`sending` with no live run — which is **also** what a crash between promotion and `ensureRun`
leaves, and the drain's self-heal used to treat the two identically: create a run and drain it.

For the flip crash that repair is the bug. The second run re-sends the broadcast — and for an
announcement it re-sends it _in full_, because an announcement issues nothing and so excludes
nobody; the first run's claims are keyed to the first run's id and exclude nothing from the second.
An offer drop is mostly shielded by the live-offer exclusion, but "mostly" is doing real work there
(redeemed and expired offers stop excluding), and a full duplicate announcement to a restaurant's
whole list is the worst mail we can send short of a wrong one.

So the self-heal asks one question first: does this campaign already have a `done` run? If yes, the
send finished and only the bookkeeping crashed — complete the flip (stamping `sentAt` from the
run's `finishedAt`, when the send actually completed) and touch nothing else. Only when no run has
ever finished does it create one. A `done` run is a safe discriminator **because broadcasts are
one-shot**: `startBroadcast` only proceeds from draft/scheduled, so a second legitimate run cannot
exist; a `cancelled` run cannot coexist with a `sending` campaign because `cancelBroadcast` flips
the campaign first; and daily-keyed automation runs never reach this path, which selects
`type = 'broadcast'` only. If broadcasts ever stop being one-shot, this check is the first thing
that breaks — revisit it before anything else.

The repair is **counted and logged**, which is not decoration. A repaired campaign drains nothing,
so it has no `runs` entry to show up in, and a silent version would be indistinguishable from an
idle tick — leaving no way to tell whether the crash window is hit once a year or forty times a
day, which is the number that decides whether this stays a repair or becomes a reason to make the
close atomic. `repaired` rides the tick summary the cron endpoint already logs and returns, and a
`console.warn` names the individual campaign. A warning, not an error: the send completed and the
repair worked, so nobody should be paged for a broadcast that was marked `sent` a minute late.

### Why a second cron trigger rather than Queues

The cron Worker already exists (§7) and the fan-out is naturally resumable from the ledger, so a
a second trigger alongside the hourly one costs a `switch` on `controller.cron` and nothing
else. Queues would add a binding, a consumer, and a dead-letter policy to get retry semantics the
claim already provides. The idle cost is one indexed query a minute.

The drain is its own endpoint rather than a branch of `/api/cron/messages`, so it gets a fresh
subrequest budget and a slow broadcast can never delay the hourly sequence.

### What it costs

Broadcast sends are paced, so a large list is minutes rather than instant, and the UI has to say so.
The `switch` on `controller.cron` is a place a typo runs the wrong job on the wrong schedule — hence
explicit cases and a default that logs and does nothing.

### What would change the answer

A list large enough to need Resend's batch endpoint (100 per call), which would take per-recipient
subrequests from 4 to roughly nothing and remove pacing entirely. Its blocker is worth writing down:
**bulk offer inserts cannot retry code collisions.** `offer.code` is globally unique and one 23505 in
a 100-row insert fails the whole statement without telling you which row, where per-recipient inserts
retry trivially. So the batch endpoint is reachable for announcements first, and for offer drops only
once code generation is made collision-proof.

## 12. A retry is the same row, and it never stops being failed

_Superseded in part by §40, the tracked-ordering-links entry (2026-08): redemption is gone, and with it the undo, the check amount and the expiry-extension control the later subsections here describe; the retry mechanics stand._

**Decided:** July 2026, with the admin operations that spec §7 asks for.

`retryMessage` in `src/lib/server/retries.ts` re-sends a failed message **synchronously, inside the
admin's own request**, by updating the row that already exists. It does not enqueue anything, does
not insert a second row, and — the part everything else rests on — **never changes `status` away
from `failed`** until the provider has answered.

### What forces this

Three other things in the system read the ledger while a retry is in flight, and each of them would
be wrong about a row that moved.

`sweepStale` matches `status = 'pending'` and compares against `created_at`. A retry that set a row
back to `pending` would hand a weeks-old row straight to the sweep, which would settle it `failed`
within the minute — possibly while the send was still going. `finishIfDrained` looks for `pending`
rows on a run, so the same move could make a completed broadcast read as unfinished, or let a run be
marked done with mail still moving.

`dueRecipients` (the drain's anti-join) and `alreadyHandled` (the sequence's) both test whether a row
**exists**, not what it says. That is the property that makes staying `failed` safe: the row is there
for the whole retry, so a drain tick or a cron pass running in the same minute cannot also mail the
same guest. It is also why deleting the row and re-sending is not an option, quite apart from losing
the recipient from the broadcast's history.

So `failed` is the correct state to sit in, and the retry needs some _other_ way to stop two admins
double-clicking into two sends.

### What we do instead

**The `attempts` bump is the claim.** It is a compare-and-set against the value just read:

```sql
update message set attempts = attempts + 1
where id = ? and restaurant_id = ? and status = 'failed' and attempts = ?
```

The loser gets no row back and is told the send is already being retried. Nothing else in the
codebase had ever incremented that column — `settleMessage` says so explicitly, deferring it to
"whatever retries a failure later" — so the counter was free to become the token. Crashing between
the bump and the settle leaves the row `failed` with a higher count and no send: visible, retryable,
and never a double-send.

**It is an UPDATE for every kind, not just the ones that must be.** A fresh insert is legal only for
`kind = 'initial'` with no run, since both unique indexes exempt it; an update is legal for all three
because it touches no column either index is built on. `message.attempts`' own comment settled this
before the code existed — _"A retry bumps this on the same row; a genuine re-send is a new row."_
Inserting would also double-count, because the owner dashboard counts `sent` rows, so one delivered
welcome would read as two.

**`provider_id` must be overwritten.** It is the Resend webhook's only lookup key. Overwrite it and a
late `bounced` event for the previous attempt finds no row and is harmlessly ignored; keep the old
value and that stale bounce flips the freshly-sent row straight back to `failed`. This looks like
carelessness and is the opposite.

**`delivered_at` and `clicked_at` must be cleared.** The webhook guards both with `is null` so a
duplicate event cannot move a timestamp. A retried row that kept the previous attempt's values would
therefore silently discard the _new_ attempt's delivery and click events, permanently, and nothing
would look wrong until a number was quietly off.

**The claim re-asserts everything, because nothing else can.** `message_scheduled_send_uq` exempts
`kind = 'initial'`, deliberately: a guest who re-submits the signup form really was emailed twice and
both rows are true. That means one offer can carry two failed welcome rows, and retrying both mails
the same code twice — and checking for an already-`sent` sibling _before_ the claim does not close
it, because in the window where both admins are mid-request neither sibling has sent yet. Both reads
say "clear", both compare-and-sets succeed on their own distinct row id, and the guest is mailed
twice.

So the sibling test lives **inside** the claim's `WHERE`, and it decides a winner rather than
looking for a loser: among failed siblings on the same `(offer_id, kind, channel)`, only the lowest
id is claimable. The ordering is arbitrary and stable, which is all it has to be — one row is
retryable, the rest report that a sibling holds the claim, and the outcome does not depend on who
clicked first.

The same reasoning applies to everything else the retry decided on a row it read several round trips
earlier. A cancel, a pause or an unsubscribe landing in that gap leaves no mark on the message row,
so a compare-and-set on `status`/`attempts` cannot see it. The claim therefore re-checks the
restaurant's pause, the campaign and run status, and the guest's consent for that channel, as
correlated `EXISTS` clauses evaluated by the database at the instant it takes the row. Passing
`blockingReason` earns the button; passing the claim earns the send.

**The daily retry budget is spent last.** Every refusal that can be known in advance — a dead phone
number, a cancelled broadcast, a sibling holding the claim — happens before `consumeRateLimit`.
Consuming it first meant a row that could never succeed ate the restaurant's whole allowance one
click at a time, and locked out the failures that _were_ fixable.

**A 429 restores no state, but does correct the record.** There is no status to put back — the neat
consequence of never having moved it, where the drain needs `releaseClaim` for the same case only
because its row is `pending`. The error text still has to be rewritten, though: left alone it goes on
describing the _original_ failure, so an admin reading "hard bounce" would conclude the address is
dead when the last attempt never reached the provider at all. `error` means "what happened most
recently" everywhere else on the row, and this was the one path that quietly disagreed.

**A cancelled broadcast stays cancelled.** `stillSending` stops the drain when a campaign or its run
is `cancelled`, and the dialog somebody clicked through to get there promised nobody else would be
emailed. A Retry button that ignored that would be the same hole through a different door — §11's
review found the first one. Only `cancelled` blocks: a broadcast that merely _finished_ is exactly
what this page is for, since retrying the forty that failed out of two thousand is the point.

**Preconditions are computed once** and used for both the greyed-out button and the send itself, so
the list cannot offer a retry the action refuses. Consent is re-read fresh rather than trusted from
the failed row: the guest may have unsubscribed in the days since, and this button is the one path
that would otherwise mail them anyway — the drain and the cron each filter consent in their own SQL,
and neither of them runs here.

### The sweep had to widen first

`sweepStale` only ever rescued rows with a run id. Nothing anywhere settled an abandoned
**non-broadcast** claim, so a reminder or review-request whose invocation died stayed `pending`
forever — and because `alreadyHandled` tests existence rather than status, that guest silently never
received that stage again. It was also invisible to a worklist that lists `failed`.

Widening it makes `pending` mean "in flight right now" for the whole ledger, which is both the fix
and the reason `message_stale_claim_idx` can drop `run_id is not null` from its predicate and still
stay near-empty: the predicate is now genuinely transient rather than merely narrow.

### Undoing a redemption clears the check amount too

`undoRedemption` sets `redeemed_at` **and** `check_amount_cents` to null, and all three reasons point
the same way. Both owner dashboards sum `check_amount_cents` with no `redeemed_at` filter, so leaving
it would keep counting revenue for an offer nobody redeemed. `recordCheck` on the redeem page is
guarded on the column being null, so clearing it is what lets staff type the right number after the
offer is redeemed again. And an amount on an unredeemed offer is not a fact about anything.

The undo can also fail with 23505, which is not defensive coding: clearing `redeemed_at` moves the
row back _into_ `offer_customer_active_uq`, so the slot is occupied if the guest has since been
issued another offer from the same send. It is caught on the bare error rather than the constraint
name, which is right here specifically — the statement touches only those two columns, so no other
unique index can fire, and `uniqueViolationConstraint` returns `''` when the driver does not name it.

Extending an expiry is a **separate, explicit control**. Undoing alone cannot revive an expired
offer, since the redeem action requires `expires_at > now()` — but moving the date an offer dies on
is a decision, and one nobody made is not an improvement. Like its siblings it checks what its own
`UPDATE` matched rather than assuming: the read and the write are two round trips, and staff
redeeming at the counter in between would otherwise have the admin told the guest has their code
back when nothing was written.

**Both writers of `check_amount_cents` share one parser.** Staff record it at redemption and an admin
corrects it afterwards; two copies of "what is a valid amount" is how the same figure comes to be
accepted on one screen and refused on the other.

### What it costs

A retry occupies the admin's request for the length of one provider call, and there is no automatic
retry of anything: a failed send sits in the worklist until a human decides. Per-restaurant daily
caps on both channels mean an admin working a long backlog will be stopped partway. `attempts` counts
tries rather than sends, so a row that failed twice reads `3`.

### What would change the answer

Retrying in bulk — a "retry all" button over hundreds of rows — cannot live in a request and would
need the same run/claim machinery broadcasts use. At that point the row would have to move to
`pending`, and `sweepStale` would need to distinguish a claim it may settle from one a retry owns.

## 13. Tests run on real Postgres, in process

**Decided:** July 2026, with the repository's first test suite.

DB-backed tests run against **PGlite** — Postgres compiled to WASM, in the test process — migrated
by the same `drizzle/` folder production migrates. `vi.mock('$lib/server/db')` is the seam. No
Docker, no Neon branch per run, no mocked driver.

### What forces this

Nearly every defect this project has actually had lived in SQL semantics rather than in TypeScript:
a partial unique index keyed on `coalesce(run_id, campaign_id)`; an `ON CONFLICT` arbiter predicate
that has to imply its index's own; a `CHECK` that passes on NULL; MATCH SIMPLE composite foreign
keys going inert; an `UPDATE` matching zero rows; `NULLS LAST` starving a queue. A mocked driver
cannot fail any of those tests — it can only confirm that we called it. A suite built on one would
have been green through every bug the review found.

The alternative with the same fidelity is a Neon branch per CI run. It costs secrets in the test
job, network latency on every assertion, shared state between concurrent runs, and a bill. PGlite
gives the same Postgres behaviour for a WASM module and a few hundred milliseconds of startup.

**Mocking the specifier, not aliasing a path**, is the other half. Most server modules import
`./db` relatively rather than `$lib/server/db`; a Vite alias on the aliased form would miss every
one of them. Vitest resolves both spellings to the same module id, so one `vi.mock` covers both.

### What it costs

**PGlite is single-connection, so genuine concurrency is unreproducible.** Every "two drains at
once" test is written as the interleaving it would resolve into — claim A, claim B, settle A — which
is more repeatable than firing two requests and hoping to hit the window, but it is not the same
thing. Two paths have no in-process seam at all: `ensureOffer`'s adopt-on-23505, which only fires
when two inserts genuinely race, and the gap between `retryMessage`'s read and its claim. Both are
covered indirectly, by the constraint that arbitrates them, and the specs say so where they stop.

**PGlite supports transactions and neon-http does not.** That is the one place the test database is
more capable than production, so a `db.transaction` would pass here and fail in a Worker. A
repository-wide grep in `src/tests/meta.spec.ts` keeps that gap visible rather than latent.

### What we do not test, and why

No component tests, and no browser runner. Routes in this codebase are deliberately thin wiring —
the rules live in `src/lib/server`, which is what the suite covers — and the UI is shadcn
composition with the lowest defect density in the repository and the highest test-maintenance cost.
The preview deploy already exercises it end to end on every PR.

### What would change the answer

A route growing real logic, rather than resolving an id and delegating, is the signal to test routes
directly. And if the interleavings that PGlite cannot produce ever stop being reachable by reasoning
— a third concurrent writer, say — that is the point to add a small Neon-backed suite for those
cases specifically, rather than moving the whole thing.

## 14. A job proves it is alive by writing a row

The scheduled sequence and the broadcast drain each record a heartbeat in `job_run` on every
successful run. Staleness there is what raises the alarm — not an error, not a failed request.

### What forces this

Every other failure in this system is recorded _by a run that happened_: a send that fails writes a
`failed` message row the admin can see and retry. A run that never happens writes nothing at all,
so the guests of every restaurant simply stop hearing from them, silently and indefinitely.

The cron Worker cannot report this on its own behalf. `post()` in `workers/cron/src/index.ts`
catches every error into `console.error`, and the handler is `ctx.waitUntil(post(...))` — so the
scheduled invocation always succeeds. Cloudflare's own cron metrics would read 100% healthy while
every POST came back 401 from a `CRON_SECRET` that had drifted between the two Workers. Alerting on
a failure rate cannot see this; only the absence of a success can.

**An external uptime pinger was the obvious alternative and does not fit.** Both endpoints are POST
and bearer-authenticated, so a pinger cannot exercise them without being handed the secret — and a
green ping would only prove the app answers, not that the sequence _ran_. The thing worth watching
is the schedule, and the schedule is exactly what a pinger cannot stand in for.

**Each job checks another, rather than a third watchdog.** A job cannot notice its own silence:
whatever would run the check is precisely what has stopped. The admin dashboard is the remaining
trigger and the only one that fires when every schedule is down together.

**Three jobs made that a ring** (`WATCHES` in `job-health.ts`), when the birthday automation left
the sequence's invocation for its own schedule. Three properties hold and they are the whole design:
every job is watched by exactly one other, no job watches itself, and every job performs exactly one
check — so a fourth costs one write rather than N. It is _data_ rather than three strings at three
call sites, which is what lets those properties be asserted in a test instead of described here, and
what stops a fourth job being added without saying where in the ring it goes.

The assignment is not arbitrary. The per-minute drain keeps the sequence, so the cheap frequent job
goes on noticing an expensive rare one within a minute of the threshold. The sequence hands its old
charge — the drain — to the birthday job, so the drain is still noticed within the hour, exactly as
before: nothing got slower, the watch moved. And the birthday job, whose lateness is the one that
costs a guest something irrecoverable, is watched by the sequence. A star — the per-minute drain
checking all three — was the alternative and is worse: it makes the frequent job the single point of
watching, so its own death blinds the alarm for everything else.

The topology is deliberately asymmetric. The per-minute drain notices a dead sequence within a
minute of the threshold; the hourly sequence takes up to an hour to notice a dead drain. That is the
right way round — the cheap frequent job watches the expensive rare one — but it means the drain's
fifteen-minute threshold governs what the _dashboard_ shows, not how fast mail arrives. Tuning it
down will not make alerts faster.

**Alerts are claimed before they are sent**, like everything else here that mails: one `UPDATE`
both tests staleness and takes the right to alert, so the dashboard loading while the drain ticks
produces one mail rather than two. A failed send deliberately keeps the claim — the cooldown then
doubles as the retry interval, where releasing it would turn a Resend outage into a mail attempt
every minute from the drain.

**The recovery edge is carried by a written column, not a CTE.** `recordJobSuccess` needs to report
the _previous_ alerting state from a single statement, and the obvious spelling — `WITH prev AS
(SELECT ...)` — is wrong: under READ COMMITTED the CTE holds the statement's snapshot while
`ON CONFLICT DO UPDATE` blocks on the row lock and then re-reads the latest committed version, so
two concurrent successes would both see the alert still open and both would mail. The `CASE WHEN
job_run.alerted_at IS NOT NULL` form is evaluated against the same re-read row version as the
update itself, so it cannot disagree with it. PGlite is single-connection, so no test in this
repository could have caught the CTE version regressing.

### What it costs

**A job that has never run never alerts.** On a freshly migrated database there is no row until the
first success, and nothing distinguishes "never deployed" from "deployed a minute ago" — so the
alarm only ever fires against a job that has succeeded at least once. The dashboard shows the
absence as its own neutral state. The alternative alerts on every fresh deploy.

**Alerts are gated on the production origin.** Previews deploy the app alone, against their own
database and with no cron pointed at them, so their `job_run` is empty or stale by construction and
every pull request would otherwise mail an outage.

**Three residual gaps, accepted rather than closed.** Every schedule dead _and_ nobody opening the
dashboard means no alert — the cross-checks need one job still running. Every trigger lives in the
app, so this detects a dead scheduler, not a dead app. And because all three cron endpoints refuse to
run at all when email is unconfigured, that particular failure silences the alarm about itself and
degrades to a line in the cron Worker's log.

**Six tuning numbers** now, in `JOBS` in `src/lib/server/job-health.ts`. The sequence is stale after
150 minutes — two missed ticks plus slack, since Cloudflare promises cron triggers eventually
rather than punctually and its windows are a day wide for review requests and three days for
reminders (§25), so a missed tick costs a guest nothing. The drain is stale after 15
minutes, far above its ~14-second batch, because it records a heartbeat on every tick whether or not
there was work. The birthday job takes **120** minutes rather than the sequence's 150, and the
difference is the one place a threshold has to account for _how it is observed_ rather than only for
what it tolerates. Birthdays beat at `:37` and their watcher — the sequence — runs at `:07`, so this
heartbeat's age is only ever sampled at 30, 90, 150, 210 minutes. A 150-minute threshold puts the
decision exactly on the 150 sample, and since the claim uses a strict `<`, whether it fires depends
on which side's variable workload ran longer that hour: alert at 2½ hours if the sequence's sends
and review refresh outlast the birthday run, wait until 3½ if not. 120 sits midway between two
samples, so one missed tick never alerts and two always do, with half an hour of clearance either
way. The sequence keeps 150 because the per-minute drain watches it continuously — no grid, no
boundary to land on.

Cooldowns of 6, 4 and 3 hours yield four, five and eight mails across a day-long outage; the
birthday job's is the tighter of the two hourly ones because its lateness is the only one that loses
something until next year.

### What would change the answer

Both halves of that trigger have since fired: the birthday automation is a third scheduled job _and_
one whose lateness costs a guest something irrecoverable. A _fourth_ job is the next point to
reconsider the thresholds — and the ring, which is where it would have to be placed. Closing the residual gaps needs a monitor that runs outside this
system entirely — a hosted heartbeat service the cron Worker pings, or a scheduled GitHub Actions
workflow checking a staleness endpoint. Either becomes worth its dependency once a paying restaurant
depends on the hourly sequence.

## 15. Which restaurants an account reaches is a table, not a column

`user.restaurant_id` held exactly one restaurant. A `restaurant_member` row per pair replaces it,
and the owner surface moved to `/dashboard/[slug]`.

### What forces this

An owner with two locations needed two email addresses. Not a hypothetical: the admin's invite
refused a duplicate address outright, and the runbook documented plus-addressing as the workaround
— two logins, two inboxes, and signing out to move between your own restaurants.

The column also carried **no foreign key**. Better Auth generates `auth.schema.ts` and has no
foreign-key concept, so anything declared there is dropped by the next `npm run auth:schema`.
Deleting a restaurant therefore left its accounts pointing at an id that no longer existed — still
able to sign in, reaching nothing. Cleaning three test restaurants out of the dev database meant
deleting their accounts by hand, which is what prompted this.

A join table fixes both at once, and fixes the second one _properly_: `restaurant_member` is
hand-written in `schema.ts`, so both its foreign keys live in a file no generator rewrites.

### What it costs

**The security argument on the owner surface had to be replaced, not adjusted.** It rested on the
restaurant being unreachable from the request. It now arrives in the URL, so `requireMembership`
re-checks the pair on every loader and every action. A layout load does not protect a POST to a
child action — that is the sharp edge, and the reason each action calls the guard itself rather
than trusting the page around it.

The URL names the restaurant by **slug**, not id: `/dashboard/trattoria-sole`, matching the
guest-facing `/{slug}/vip`. The usual reason to prefer an id — slugs change and break links — does
not apply, because this one cannot change once the restaurant exists; the printed QR codes depend
on it, and the admin edit form parses with `includeSlug: false` for that reason. Nothing about the
guard rests on the parameter being hard to guess, which is what makes a public identifier fine
here.

`requireMembership` answers 404 identically for "no such restaurant" and "not yours" — not to
conceal which restaurants exist, which a slug printed on a QR code cannot do, but because to
somebody holding no membership the two are the same answer.

Role stays on `user` and says what kind of account this is; membership says which restaurants.
There is deliberately no role on the membership row: a staff login's identity _is_ a restaurant
(`slug@staff.customersfly.com`), so owner-here-staff-there cannot arise, and putting a role there
would invite someone to build it.

Staff went through the same table rather than keeping the column. One mechanism to reason about,
at the cost of a slightly larger change; a staff account simply always holds exactly one row.

### What would change the answer

Per-person staff accounts instead of one shared counter login, which would want a role on the
membership after all. Or Better Auth growing per-resource authorization, at which point the guard
could lean on the library rather than on our own lookup.

Administrators hold no membership rows and never will; they reach the owner surface through the
same guard by role alone — see §38.

## 16. The chart palette is shadcn's `amber`, re-anchored per mode, and the review chart plots the gain

`--chart-1` through `--chart-5` are the Tailwind amber ramp shipped by shadcn-svelte's `amber`
theme — but **light mode runs amber-600→950 and dark mode runs amber-300→700**, rather than the
single shared set the registry actually publishes. The review chart plots reviews _gained_ over the
period rather than the running total.

### What forces this

**The bespoke palette had two slots that were invisible as marks.** `--chart-1` was the brand amber
at `oklch(0.8 0.152 78)` — the same value as `--primary` — which measures **1.87:1** against the
light card (`#fffdf9`), against the 3:1 WCAG floor for a graphical object. `--chart-5` was 1.76:1.
In dark mode both were near 10:1, which is what made this easy to ship without noticing: whichever
mode you happen to have open, the chart looks fine.

`--primary` is fine at that lightness because it is a _background_ with `--primary-foreground` on
top; contrast is a property of the pair, not of the colour. A chart mark sits directly on the card,
so it needs its own ratio and cannot inherit one. That two tokens held the same value was the trap:
it read as "the brand colour", and only one of the two uses was safe.

**Adopting shadcn's `amber` verbatim would have reintroduced exactly that bug.** The registry
publishes one set of five values used in _both_ modes — amber-300/500/600/700/800. On this theme's
surfaces that is 1.42:1 for `--chart-1` in light mode, worse than the 1.87:1 originally being fixed,
plus 2.11:1 for `--chart-2` light and 2.48:1 for `--chart-5` dark. Three of ten slots fail.

This is not a shadcn bug, and it is the thing to understand before "correcting" the split below.
Their chart palettes are single-hue **sequential ramps** built for stacked or multi-series charts,
where the job is separating series _from each other_; they are not validated for contrast against
the surface, and amber-300 measures ~1.4:1 on shadcn's own white too. A ramp that spans light to
dark cannot clear a floor against both a near-white and a near-black card at once — the light steps
die on the light card and the dark steps die on the dark one. Splitting the ramp per mode is what
makes it usable, and it costs nothing: each mode still gets five ordered steps of one hue.

Anchored that way every slot clears the floor in the mode it appears in — light 3.14 / 4.97 / 7.02 /
8.95 / 14.77, dark 12.20 / 10.28 / 8.23 / 5.53 / 3.49, all against the card, and each also clears
against `--background`. The tightest is `--chart-1` light at **3.03:1** on the page background;
that passes, but it is a 1% margin, so it is the first thing to re-measure if the background is ever
lightened or the ramp reordered.

The palette still fails as a _categorical_ set, and moving to a single-hue ramp is a deliberate
trade rather than a fix. Every slot is now literally the same hue family, separated only by
lightness: worst adjacent separation is 1.27:1 in light and 1.19:1 in dark, and the two slots
actually in use — `--chart-1` for revenue, `--chart-3` for reviews — are 2.23:1 apart in light and
1.48:1 in dark. That is better than the bespoke palette managed at its worst (`--chart-1` against
`--chart-5` was 1.03:1, all but identical luminance) and it is at least _ordered_, which a ramp
gives you and a set of analogous hues did not. It still means **a chart on this theme cannot grow a
second categorical series without new colours** — a hue outside amber, not another slot. Validate
any pairing before shipping it, rather than trusting that two named slots must be distinct.

What was given up: `--chart-3` used to be a green (hue 132), the one genuinely non-warm slot. It
was the closest thing to a second categorical colour, and it is gone in exchange for the whole
palette being derivable from shadcn-svelte's `amber` theme plus the per-mode split.

**Plotting the review total would need a lying axis.** A count climbing 87 → 114 is a near-flat
line on a zero-based axis: the growth, which is the entire point of the chart, is invisible. The
usual fix is to truncate the y-axis, which is defensible for a bare line and not defensible under a
filled area, where the area _is_ the magnitude. Plotting the gain since the period opened gives a
series that genuinely starts at zero, so the axis stays honest and the climb is still legible. The
lifetime total keeps its place on the tile above.

The chart's peak and that tile's delta are therefore the same number, and both are measured from the
level on the day _before_ the window — not the first day inside it. Computed separately they were
off by one review, with the chart peaking below the badge sitting directly above it;
`windowOpenedOn` and `levelAt` in `src/lib/dashboard/series.ts` exist so there is one answer.

**A range whose opening level was never read is refused, not truncated** — and this is the bit that
will look like a bug to whoever reads it next. Showing the readings we _do_ have seems strictly more
generous, and it is what the code did first. It is wrong twice over: the gain would be measured from
the first reading inside the window while the axis still says the window began earlier, and that is
precisely the case where `levelDelta` returns null — so the card drew a climb underneath a badge
showing nothing at all. A restaurant two days into tracking got a two-point line under a control
reading "30 days". Refusing buys an invariant worth more than the extra pixels: **the chart renders
exactly when the tile has a delta, always spans the full range, and always peaks at that delta.**
The shorter ranges still draw as soon as their own opening is known, which is what the empty state
points the reader at.

Two smaller traps in the same arithmetic, both of which shipped once:

- `levelAt` walks back over the _data_, never a floor the caller computes. The floor used to be
  `today - HISTORY_DAYS`, which is exactly the day the previous window's opening level is read on,
  so that one lookup could not step back a single day and a solitary missed Places run turned the
  90-day tile's percentage off with no other symptom.
- A provider must supply **`HISTORY_DAYS + 1`** days — `today - HISTORY_DAYS` _inclusive_, because
  that is the day the longest range's comparison opens on. `demoHistory` generated exactly
  `HISTORY_DAYS`, so the public demo lost that percentage on every single load while its other
  three tiles kept theirs.

### What it costs

Revenue is plotted **estimated**, not recorded — recorded alone would be a chart of how diligently
staff type in check amounts. It is labelled as the estimate everywhere it appears, and the recorded
figure sits under the chart, because §6 requires the measured and the modelled to be told apart.

A restaurant with few redemptions gets a sparse 7- or 30-day chart, since most days genuinely have
no redemption. That is the trade for daily granularity, and the 90-day view groups by week for
exactly this reason.

### What would change the answer

Re-theming, or pulling the palette fresh from the registry. Run every slot through a contrast check
against **both** surfaces in **both** modes first — the failure here was not a bad eye, it was
nobody computing the number, and a registry theme will not compute it for you. A CLI `init` or a
theme update will happily overwrite the per-mode split with the registry's shared set; that is a
regression, not an upgrade, and the numbers above are what catches it.

A chart needing a second categorical series. No slot in a single-hue ramp can supply one — that
needs a hue outside amber, chosen against the same floor and checked for CVD separation against
whichever amber step it sits beside.

## 17. A daily automation's run is named by its date

**Decided:** July 2026, building birthday offers.

`campaign_run.run_key` holds the restaurant's **local date** for an automation that runs on a
cadence — `2026-07-30` — with a partial unique index on `(campaign_id, run_key) where run_key is
not null`. Broadcasts leave it null and are untouched.

### What forces this

§11 established that the _run_ names the claim: `message_broadcast_claim_uq` is
`(run_id, customer_id, channel)`, and `offer_customer_active_uq` keys on
`coalesce(run_id, campaign_id)`. Both were built so a perpetual campaign's second year cannot
collide with its first.

That solves next year. It does not solve **this afternoon**. `campaign_run_live_uq` allows one
_live_ run per campaign, which is what makes `ensureRun` idempotent under two concurrent ticks —
but the birthday job finishes its run inside the tick, and the moment it does the slot is free.
The next hourly tick would create a second run for the same day, and because every dedup key is
`run_id`, that second run collides with nothing: new run, new id, no message claim, no active
offer. Every guest with a birthday gets a second email and a second code.

The alternative was to read the last run's `startedAt`, convert it to the restaurant's zone, and
compare dates. That is a read-then-write across two ticks with no transaction to hold them apart —
precisely the shape this codebase avoids everywhere else. Naming the run and letting a unique
index arbitrate makes "already ran today" a fact rather than an observation.

### What it costs

A nullable column on a table where most rows will never use it, and one more partial index.

`claimDailyRun` is deliberately **not** an option on `ensureRun`. Their return values mean opposite
things: `ensureRun` is get-or-create, so losing the race still hands you the live run and you
proceed; `claimDailyRun` returns null when it loses, and the caller must do nothing. An optional
argument that inverted the meaning of a return value is how the double-send gets reintroduced by
someone being helpful.

It also has to sweep a previous day's run left `running` before inserting, or that row collides on
`campaign_run_live_uq` — a _different_ index, which the `onConflictDoNothing` on the key would not
swallow — and wedges the campaign permanently.

### The run is resumed, not refused

`claimDailyRun` returns null only for a day that is **finished**. A run still `running` under
today's key comes back, so the tick continues it.

That distinction is the point. A Worker cut off mid-send — edge timeout, deploy, a provider rate
limit — leaves the run open with guests unreached. Refusing any existing run would strand every one
of them until their next birthday, silently, which is the same class of failure §11 was written to
prevent and would have been reintroduced by the fix for it. Resuming is safe because the per-guest
claim on `(run_id, customer_id, channel)` is what actually prevents a duplicate; the run only
decides which _day_ is in progress.

The job therefore closes its run **only** when it ran out of guests, never when it ran out of
budget, and hands a rate-limited claim back with `releaseClaim` rather than settling it `failed` —
a failed row satisfies the claim index for good, and that guest would never be retried.

### The one loss a date-keyed run cannot ride out

"The run stays open and resumes" holds within the day and no further. If the daily SMS spend
ceiling stays exhausted from the tick that hit it until the restaurant's local midnight, the next
day's `claimDailyRun` sweeps yesterday's still-`running` run to `done` (it must — the live-run
index allows one), and the un-texted guests are gone until next year: the year anti-join
correctly refuses to re-run a past date. This is accepted rather than fixed — carrying guests
across a date boundary would mean a birthday text arriving days late, which is worse than absent
— but it must not be _silent_: `BirthdaySummary.smsBudgetExhausted` and a per-restaurant
`console.warn` in `runBirthdays` are the evidence, and a day that logs them is a day to check the
budget against the list sizes. The birthday emails are unaffected throughout.

### What would change the answer

Interactive transactions, which neon-http does not have. With one, a read-then-write guard would
be sound and the column unnecessary. Also: an automation that legitimately runs more than once a
day would need a finer key than the date — the mechanism holds, the value changes.

## 18. Fanning out is one loop, with the callers supplying only what differs

**Decided:** July 2026, after building the birthday automation beside the broadcast drain instead
of on top of it.

`src/lib/server/fan-out.ts` owns the send loop: issue the offer, claim the recipient, pace, send,
settle, and close the run when it is genuinely drained. `broadcast-drain.ts` and `birthdays.ts`
each supply four things — which recipients are still due, what offer to issue, what email to build,
and whether the run may still send — and nothing else.

### What forces this

The birthday job was written next to the drain rather than on it, and reproduced, in order, every
failure the drain had already solved:

1. a run that could not resume, so a tick cut off mid-send stranded the rest of that day's guests
   until the following year;
2. a rate-limited send settled `failed`, which satisfies the claim index permanently and so
   retired that guest from the run for good;
3. an unbounded batch, with no deadline and no ceiling, inside a shared ~100s request;
4. a run closed by an overlapping tick while the first was still sending it;
5. a resumed run that started from the top, re-touching everyone already reached — which is also
   how a guest who redeemed in between was issued a second live offer, since
   `offer_customer_active_uq` is partial on `redeemed_at is null`.

Five bugs, all in the run lifecycle, none of them novel. The drain had the answer to every one of
them in code, tested, at the time each was written. What was reused were its _pieces_ — `ensureOffer`,
`claimBroadcastMessage` — while its _control flow_ was rebuilt from nothing. The pieces were never
where the difficulty was.

### What it costs

Four seams to hold in mind instead of a straight-line loop, and one indirection between a caller
and the thing that mails its guests.

Against that: one drill on the engine now turns tests red in **both** suites, so the loop is
covered twice over by tests written independently, and a third automation — win-back is next —
inherits all five answers instead of rediscovering them. The birthday job also silently gained the
drain's better pacing, which measures from the send's _start_ so the provider's own latency counts
toward the interval, rather than sleeping a flat gap afterwards.

Run _selection_ deliberately stays outside. A broadcast is a campaign somebody set to `sending`; a
birthday is a date in a restaurant's own timezone reached at 9am local. Those are genuinely
different questions, and folding them in would have produced a parameter that means two things.

### The offer is a value, not a callback

`FanOutSpec.offer` is `PlannedOffer | null` as a **field**, and the interface is generic over which
it is, so `email` receives a real `IssuedOffer` when the run carries an offer and `null` when it
does not.

It was a callback first, taking the recipient and returning `PlannedOffer | null`. Two things were
wrong with that. Neither caller ever read the recipient — the decision comes from the campaign, so
it is per _run_ — and because a callback's result cannot be correlated with another member's
parameter, every `email` had to accept `IssuedOffer | null` and branch on a null half of them could
never see. The birthday spec papered over that with `!`, which would have put the string
"undefined" into a real guest's offer code and linked them to `/offer/undefined` had the invariant
ever slipped.

Setting `offer: null` on the birthday spec now fails to compile at all three uses. That is the
check worth keeping: the impossible case is unrepresentable rather than commented about.

It also fixed something quieter. As a value the expiry is computed once per run, so every offer in
a batch shares it; the birthday job previously recomputed per guest, and a batch spanning local
midnight would have handed two guests different expiry dates for the same send.

### SMS at scale happened, and the seams grew rather than forked

This entry used to end by naming "SMS at scale" as what would force a redesign. It arrived with
§23, and the redesign was smaller than expected because the temptation — a second engine for texts
— is the exact mistake this entry exists to record.

What changed: `email` became optional and `sms` joined it, and **the presence of a builder is the
channel being on**. A caller derives which builders to pass from its campaign's `channels`, so
there is still one place that decides what a run sends and it is the same place that decides who is
due. The rest of the loop is untouched: one offer per recipient, cited by both channels' rows;
`message.channel` was already part of both claim indexes, so a recipient on 'both' holds one claim
per channel with no schema change at all.

Three things are genuinely new, and each is a rule the email path did not need:

- **The budget is charged before the claim.** A text refused on our own daily spend cap has written
  nothing, so the recipient is simply still owed it and the run stays open — no claim to unwind, no
  refund to get wrong. That is the opposite of the email 429, which happens _after_ the claim and
  has to release it (§11), and the asymmetry is deliberate: the email limit is the provider's and is
  discovered by asking, while the spend cap is ours and can be asked about first.
- **21610 settles `skipped`, not `failed`.** It is Twilio reporting an opt-out we did not know
  about, and `failed` would put a one-click re-send in front of an admin. The signup path writes no
  row at all for this; here the claim already exists, so `skipped` is the closest a claim-first
  shape can get, and the row's existence is what stops the run re-selecting them.
- **An unusable phone number also settles `skipped`.** Not a nicety: a recipient with no row for a
  channel is due again every tick, so a number predating E.164 validation on the signup form would
  hold a run open forever — the same failure `OfferWindowClosed` exists to prevent, reached by a
  different road.

The audience widened with it, and that is where a mistake would have been silent: eligibility is
now "reachable on **at least one** of the channels this send uses", so a guest who unsubscribed from
email but holds SMS consent is a recipient of a text broadcast. An unconditional
`email_opted_out_at is null` would have left them out of a send they had every right to receive,
and nothing would have reported it. Progress counts distinct **recipients** for the same reason: a
row count on a 'both' run reaches twice its own denominator.

### What would change the answer

A provider with a batch endpoint. The seams still assume one message per recipient with a claim in
front of it — two channels, but each of them one at a time.

An offer that genuinely varies per recipient — a tiered reward, say. That is a real reason to make
`offer` a callback again, and at that point both builders' parameters have to widen with it.

---

## 19. Re-subscribing needs proof of inbox ownership; the signup form is not proof

**Decided:** July 2026, after a review of the public VIP signup action.

An address with `emailOptedOutAt` set cannot be put back on the list by the signup form. A
re-submission for one writes nothing at all — no profile fields, no consent stamps, no offer —
and sends a single confirmation whose tokenised `/resubscribe` link is the only thing that can
clear the opt-out. Birthdays are fill-once: a submission may set one that is absent, never
re-date one already on record.

### What forces this

The form is public, unauthenticated, and keyed on an email address, which is not a secret. Every
existing-customer path therefore runs on a submission from _someone_, not necessarily the guest.

The previous code cleared `emailOptedOutAt` on any re-submission with the consent box ticked, and
the comment defending it argued that the tick was "the same strength of signal as an email
unsubscribe click". It is not, and the difference is the whole entry: the unsubscribe link carries
`unsubscribeToken`, a secret that only ever travels to that inbox, so clicking it _proves_ the
clicker reads the mail. Ticking a box next to a typed-in address proves nothing.

That asymmetry matters more for email than the equivalent for SMS, and this is the part worth
reading before "simplifying" the two back together (see §2, which is the other half of it):

- `smsOptedOutAt` **caches** Twilio's block list. A guest who really replied STOP stays blocked by
  Twilio whatever we store — the next send comes back 21610, a 400 with no message and no charge,
  and re-caches it. The column can be wrong in either direction without consequence, so clearing
  it on a re-submission is safe and it still is.
- `emailOptedOutAt` **is** the state. `canEmail`, the hourly sequence, the birthday job and the
  broadcast drain all filter on it and nothing else. There is no provider-side list underneath to
  catch a mistake, so one anonymous POST re-enrolled an address in every future automated send —
  a CAN-SPAM problem, not a bookkeeping one.

Birthdays are the same shape of hole with a different payload: a movable birthday is a repeatable
birthday offer, claimable by anyone who knows the address. Fill-once closes it while still letting
a guest who skipped the field at signup add it. Both columns key off the month alone, because the
DB CHECK holds them null together and pairing a stored month with a submitted day would produce a
date neither party entered.

### The confirmation email is deliberately not gated on `canEmail`

It is the one message an opted-out address may receive, and the exception is narrow on purpose: a
single transactional confirmation, carrying no marketing and no offer, sent in direct response to
the recipient's own signup attempt. That is the standard double opt-in — refusing to send it would
leave a guest who genuinely wants back in with no way in at all. `isPaused` still applies, and the
send consumes the same rate-limit keys as any other, so it cannot become a mail cannon.

It also carries **no unsubscribe link**, which is why it is the single template excluded from the
"every guest email carries one" check in `templates.spec.ts`. The reader is already unsubscribed;
offering to unsubscribe them again is circular. The exclusion is asserted in that spec rather than
left to look like an oversight.

### It is also not in the `message` ledger

Every other guest send in `[slug]/vip/+page.server.ts` is followed by a `recordMessage`, so this
one's absence looks like an oversight until you try to write it. `message.campaign_id` is
`NOT NULL`, deliberately — the ledger holds campaign mail, and that column is what keeps it that
way — and this confirmation belongs to no campaign. Filing it under the welcome campaign would
attribute an offerless transactional send to a campaign that never sent it, and would put a row in
the admin's retry list that `needsOffer` in `retries.ts` can only ever grey out, since a
welcome-campaign row carrying no offer is `offer-missing` by definition. Worse, the retry
builder falls through to `welcomeOfferEmail` for anything on a welcome campaign, so a row that did
somehow become retryable would mail an opted-out guest a welcome offer with a null code.

So it sits with the sign-in codes and owner invites (functional spec §4). The cost is real and
worth naming: a failed confirmation is visible only in the worker log, not on the admin's failed-
sends page. It is bounded by the flow being idempotent — the guest simply submits the form again,
and nothing has been written that a second attempt would conflict with.

What would change this: a ledger that can hold transactional guest mail, which means making
`campaign_id` nullable and teaching `retries.ts` a kind it must never re-render. That is a real
change to the sending core for one message, and it should wait until there is a second one.

### Three tighter options, weighed and declined

Each of these is the obvious next turn of the screw, so they are recorded as decisions rather than
left to be re-proposed:

- **A dedicated, tighter rate limit for the confirmation.** It shares the ordinary `send:` keys, so
  a real restaurant will send at most 5 an hour to one address and the demo 3 — repeat submissions
  by a stranger can therefore put more than one confirmation in an unsubscribed inbox. A separate
  `confirm:` namespace at one a day would cap that at one. Declined for now: it is a second limit
  to reason about and a second thing to tune, guarding a message that is already short, offerless
  and self-explaining about being ignorable. Revisit if this is ever seen used to nag someone.
- **An expiring resubscribe token.** The link reuses the stable `unsubscribeToken`, so it does not
  expire — an old forwarded email keeps working. Deliberately the same property the unsubscribe
  link has always had, and the worst a stale link does is put an address back on a list it can
  leave again in one click. An expiring token costs a migration, a second credential per guest,
  and an expired-link state that needs its own way to request a fresh one.
- **Locking `name` the way birthdays are locked.** Declined because the column is `notNull`
  from signup, so fill-once would freeze it permanently: a guest who typed their name wrong would
  need an owner or an admin to fix it. The harm it leaves open is bounded to how that guest is
  addressed in their own mail, which is a different order of thing from a re-datable birthday
  (a repeatable offer) or a re-pointable phone number (someone else's inbox).

### What it costs

A guest who really did unsubscribe and really does want back in now needs two actions instead of
one, and the VIP page can only tell them to check their email.

It also leaks one bit, and this file should say so rather than imply otherwise: **`confirm` is a
status that appears for opted-out addresses and nothing else**, with its own wording on screen, so
anyone able to post the form can test an address for it. The copy never says "you previously
unsubscribed" — that reason belongs in the inbox, the one place only the owner reads — but a
distinct screen is inference enough, and the wording alone is not privacy.

It is also not fixable while the flow still works. A returning guest has to be told to go and look
in their inbox, and a subscribed guest is told something else; the two cases are therefore
distinguishable by construction, and collapsing them would mean either misleading the guest who
needs the instruction or withholding it. What the screen still withholds is everything else — the
name, the birthday, the offer history, and any power to change any of them — and the one bit costs
someone who already knows both the address and the restaurant it belongs to.

Re-using `unsubscribeToken` rather than minting a resubscribe token keeps this migration-free and
keeps one credential per guest. It is the same secret, used for the inverse operation, at the same
strength.

### What would change the answer

The Phase 2 preference centre. Once a guest can authenticate, profile edits and channel
preferences stop being guesses about who submitted a form, and the confirmation round-trip can
collapse into it. Phone would move at the same time — it is still never updated from an
unverified submission, for the same reason as everything above.

## 20. Cancelling a run retires its undelivered offers

_Superseded by §40, the tracked-ordering-links entry (2026-08): nothing retires offers any more — a tracked ordering link never dies and excludes nobody from later drops, so cancelling a broadcast now only stops its sends._

**Decided:** August 2026, reviewing the cancel path after the run-exemption fix.

`cancelBroadcast` retires the stopped run's offers that never reached their guest, with the ledger
deciding which those are and which remedy each gets:

- unredeemed, cited by **no** message row → **deleted**;
- unredeemed, cited only by **`failed` or `skipped` rows that never reached the guest** →
  **expired** (`expires_at = now()`);
- anything else — a `sent` row, a `pending` send possibly landing this second, or a failed row
  bearing evidence of delivery — untouched.

Everything else about cancelling is unchanged: mailed recipients stay mailed, and the run and
campaign flip to `cancelled` exactly as before.

### Why cancel is the path that needs it

An offer with no message row — minted, then the claim crashed or was refunded before the send —
is not normally a problem anymore. §11's `exemptRunId` keeps its holder selectable by their own
run, so the next tick adopts the orphan and mails it. **Cancel is the one way a run ends with no
next tick.** Its orphans will never be adopted, and the exemption does nothing for them once the
run is dead: every _future_ offer drop sees them as ordinary live offers and excludes their
holders (§11's policy) until they expire. Weeks of reachability lost to a code that never left the
building, from a broadcast the restaurant explicitly stopped — so the cancel cleans up after
itself.

The failed-send case is the same harm through a different door, and it is **deterministic**, not a
race. A bounced address settles `failed`, and on a live campaign that row is a retry candidate on
the admin worklist — the offer must stay intact for it. Cancelling closes that door for good:
`RESENDABLE_CAMPAIGN` excludes `cancelled`, so the code can never be resent, yet the guest would
have kept holding it — blocked from every future drop by a coupon that bounced. Once the cancel
lands, "will be retried" has collapsed into "was never delivered", and the offer is retired with
the rest.

A run that ends any other way needs no sweep: a `done` run drained its list, adopting its orphans
on the way, failed rows stay retryable because their campaign stays `sent`, and an orphan that
dies waiting fails its recipient with the dead offer cited in the ledger (see "A 429 refunds the
claim" under §11 — the `OfferWindowClosed` paragraph).

### The ledger is the arbiter, and the cascade makes the guard load-bearing

Delivery is decided by the anti-join on `message`, per §11's rule that the ledger is the one
answer to "did we mail Alice". A `pending` row is a send possibly in flight this second — its
offer must outlive the cancel, at full length, or the guest could open a code that is already
dead. A `sent` row is history and its offer is untouchable.

The guard is not politeness. `message.offer_id` is `ON DELETE CASCADE`, so deleting a mailed offer
would silently take its ledger row with it — the exact divergence §6 and §11 exist to prevent. The
`NOT EXISTS` is what stands between this sweep and the send history.

### Why two remedies rather than one

**Delete** the uncited, because the code was never communicated and the row is not history — it is
a leftover artifact of a run that did not finish. Expiring it would keep the guest reachable
eventually but leave a phantom in every count of offers issued. `redeemed_at is null` is checked
anyway — a redemption is a fact about the till, and facts stay — though an unmailed code being
redeemed should be impossible.

**Expire** the undelivered-failed, because deleting is not available: the cascade would take the
`failed` row with it, and that row is the record of the attempt — the same reason a failed row
"never stops being failed" (§12). Expiry frees the guest just the same, since the §11 exclusion
tests `expires_at`, without rewriting what happened. The expiry update runs after the delete,
which is what lets its guard start from a plain "no citing row outside `failed`/`skipped`" — by
then every unredeemed offer left on the run is cited. `skipped` joined `failed` when SMS gave the
status a second meaning worth guarding against: a `skipped` text (unusable number, a 21610
opt-out, SMS unconfigured) is a send that never happened, so a guest whose only citing row is
`skipped` never got their code, and sparing the offer on its account would strand them behind the
§11 exclusion until it lapsed. The `expires_at > now()` condition keeps it from re-dating an
offer that had already lapsed on its own; when a code died is a fact too.

**Completion retires too, but only the skipped-only offers.** Cancellation is not the only way an
offer ends up undelivered: a `skipped` text — unusable number, cached STOP, a 21610 — is exactly
what lets a run _drain normally_ without delivering, so a text-only run can close with guests
holding live codes they were never told about. `retireSkippedOnlyOffers` runs when the engine
wins the close (once per run, every engine caller) and expires offers cited by nothing but
`skipped` rows. It deliberately spares `failed`-only offers, where the cancel path expires them:
on a completed run a failed send is still on the admin retry worklist (§12), and expiring its
offer would grey the one button that can still deliver it — a cancel is what withdraws that
promise, completion is not.

**`failed` is not proof the guest never got the mail**, and the guard does not treat it as one.
The Resend webhook (§8) flips a send to `failed` on a bounce, a complaint, or a post-accept
failure, deliberately keeping `sentAt` and `deliveredAt` — the mailbox's verdict is the later,
truer fact. A delivered-then-complained send is therefore a `failed` row for a code **sitting in
the guest's inbox**, and expiring it would kill a promise they can see. So the expiry also demands
no evidence of receipt on any citing row: `deliveredAt` set, `clickedAt` set (they opened the
offer link), or an `email.complained` error — a complaint presupposes receipt even if the
delivered event was lost — all protect the offer. A bounce leaves `deliveredAt` null, which is
exactly the guest the expiry exists to free.

### The cancel is a snapshot, so the drain re-runs it

The rows the sweep rightly spares keep moving after it runs, and three transitions recreate the
exact state it exists to clear:

- a spared `pending` claim settles `failed` — its own drain seconds later, or the stale-claim
  sweep within `STALE_PENDING_MINUTES`;
- a spared `sent` row is flipped to `failed` by a late bounce webhook, minutes after the mail went
  out — or hours, if Svix had to retry;
- a 429 refund deletes its claim after the snapshot, leaving the offer uncited again with no run
  left to adopt it.

A cancelled run never drains again, so nothing would ever look at those offers a second time.
Rather than teach `settleMessage`, `releaseClaim`, the stale sweep and the webhook each to notice
a cancelled run — four call sites carrying one policy — the retirement is **idempotent**
(`retireUndeliveredOffers`) and the broadcast tick re-runs it (`retireCancelledRuns`) within
`RETIRE_CANCELLED_HOURS` of a cancel, the same way the tick already repairs stale claims and
crashed flips. It runs after the stale sweep on purpose, so a claim failed by the sweep is
retired in the same invocation. The count lands in the tick summary as `retired`, for the same
reason `repaired` is counted: a non-zero is the evidence the late transitions actually happen.

### Which runs to sweep is decided by the campaign, never by who won a status update

`cancelBroadcast` flips the campaign, then the `running` run — two statements, and a concurrent
drain can win `finishIfDrained`'s close (`running` → `done`) between them. Both sides lose their
follow-up on purpose: the drain's flip to `sent` is rejected because the campaign is already
`cancelled`, and the cancel's run update finds nothing `running`. The statuses end up right — a
cancelled campaign over a `done` run — but a sweep keyed on either statement's `returning()`
would run for nobody, and the failed recipients on that run would stay stranded.

So both sweeps select their runs independently of the updates: `cancelBroadcast` retires every
run its campaign has (one, in practice — broadcasts are one-shot), and the tick's pass joins on
**`campaign.status = 'cancelled'`** with no condition on the run's own status. That join is also
what lets the pass complete a cancel that crashed between its two statements — a `running` run
under a cancelled campaign, which no drain will ever select again (`campaignsNeedingDrain` wants
`sending`). The pass flips it and then retires, mirroring the crashed-flip repair; and since a
stuck run has no `finishedAt`, the freshness window deliberately does not apply to it — broken
has no age. Repairing it stamps one, which starts its ordinary window.

What remains open, on purpose:

- An offer minted just _before_ the sweep can still be deleted out from under the claim insert,
  which then fails that one recipient's FK and is counted by the per-row handler — correct, since
  the broadcast is cancelled, but it is log noise this sweep introduces.
- Past `RETIRE_CANCELLED_HOURS`, whatever somehow slipped every pass keeps the backstop the
  system always had: the offer lapses on its own schedule. The window is sized against the
  slowest late transition with a day's margin, and an unbounded pass would mean every tick
  forever re-scanning every cancelled run in history.

## 21. Broadcast wall clocks belong to the restaurant, and the server converts them

_Superseded in part by §40, the tracked-ordering-links entry (2026-08): offers no longer expire, so the fixed end date and everything about writing one are gone; the send-time scheduling in the restaurant's zone and the DST policy stand._

**Decided:** August 2026, fixing the composer's timezone parsing.

The composer's two pickers — a `datetime-local` send time and a `date` offer end — post plain
wall-clock strings with no offset. The server reads both **in the restaurant's IANA zone**
(`restaurant.timezone`): `parseBroadcastForm` and the `start` action convert through
`parseDateTimeLocalInZone` / `endOfDayInZone` in `src/lib/server/time.ts`, and what is stored is
the resulting UTC instant, which is what `promoteScheduled` and the redemption gate compare.

### Why not the browser's zone, or the server's

Bare `new Date()` on these strings was the original bug, twice over. A `datetime-local` string
parses in the _server's_ zone — UTC on workerd, the developer's own zone under `npm run dev`, so
the four-hour shift was invisible locally. A date-only string parses as **midnight UTC per the
ECMAScript spec, everywhere** — so "July 30" died at 8 PM on the 29th in New York, the email
said "Valid until July 29", and dev showed the same thing had anyone looked. The browser's zone
is no better an anchor: an admin composes broadcasts for restaurants in other timezones, and
"6:00 PM" must mean the restaurant's dinner time, not the admin's. The restaurant's zone is the
only party to the conversation that doesn't move.

### The end date is end-of-day, like every other expiry

A fixed `offerEndsAt` becomes the last moment of the picked day in the restaurant's zone — the
very instant `offerExpiresAt` produces for a counted expiry, because both call the one
`endOfDayInstant` (defined under the DST policy below). Anything else and the two kinds of
expiry would make different promises through the same email template. End-of-day is also what
lets an owner pick _today_ as the end date; under midnight parsing, "today" was already past by
the afternoon and the form refused it.

### The offer must outlive the send, enforced at the writers

`startBroadcast` refuses a send whose fixed end date has passed — or would have passed by the
scheduled time — and `saveBroadcast` refuses an edit that moves a _scheduled_ campaign's end
date to or before its send time, which is reachable because scheduled campaigns stay editable.
Those are the only two writes that can produce the scheduled state, so holding the invariant
there is what lets `promoteScheduled` stay a pure time comparison, with no third copy of the
check at promotion.

### DST policy

A zone's offset cannot be read off a wall time directly — it depends on the instant — so
`zonedTimeToUtc` samples it a day either side of the wall time and lets the zone confirm a
candidate. The obvious shortcut, sampling at the wall time itself and correcting once or twice,
is wrong by an hour for real times near a transition and — subtler — resolves the strange times
in **opposite directions either side of UTC**, which is exactly how it was first written and why
the tests pin both New York and Paris. The policy, uniform in every zone: every wall clock that
exists is exact; a spring-forward gap time keeps the pre-transition offset, shifting it forward
by the width of the gap (02:30 in New York's gap sends when 03:30 does — never skipped, the same
rule Java and Temporal chose); a fall-back time that occurs twice takes its **first** occurrence.

"End of day" is deliberately **not** the wall clock 23:59:59.999 but _the first instant of the
next local day, minus a millisecond_ (`endOfDayInstant`). DST can deform a day's final hour:
Greenland springs forward straight over midnight, so 23:59:59 never happens on that date and
naming it would push the expiry an hour into the next day — the email then promises the wrong
date; Chile falls back at midnight, so 23:59:59 happens twice and naming it would end the offer
an hour before the day's clocks run out. "Just before tomorrow starts" is right in every case,
and it costs nothing on ordinary days. One accepted edge remains, noted so nobody rediscovers it
as a bug: an instant from the _second_ pass of a doubled hour re-renders as a wall clock the
parser resolves to the first, so re-confirming it through the editor would move it an hour — the
composer itself can never store such an instant, so it is not worth code.

### One Intl boundary, in shared code

`$lib/wall-clock.ts` holds `safeZone`, `partsInZone`, `dateTimeLocalInZone` — the instant →
input-string inverse — and `zonedDateFormat`, which every page uses to render an instant in a
restaurant's zone. It is deliberately the **one** layer that hands a zone to Intl: everything in
it sanitizes an unusable stored zone to UTC and caches the formatters (zone validity never
changes in a process, and the fan-out formats an expiry per recipient), so callers pass
`restaurant.timezone` raw and a bad row degrades instead of crashing a render. The editor needs
the inverse in the browser — seeding both inputs and flooring the picker's `min` on the
restaurant's clock — because if it rendered `toISOString()` while the server parsed in-zone,
every open-and-save would shift the schedule by the offset; the round-trip property (`parse`
then `format` returns the picked string, DST days included) is pinned in `time.spec.ts`. The
parsers themselves stay in `$lib/server/time.ts` — only the server ever turns a wall clock back
into an instant, and the `start` action shares `save`'s field parser (`parseScheduledFor`) so
the two buttons cannot drift on what counts as a valid send time.

## 22. CSV date columns are rendered per what they mean, not per how they are stored

_Superseded in part by §40, the tracked-ordering-links entry (2026-08): the offers export lost its `Expires` and `Redeemed` columns along with expiry and redemption themselves; the per-column rendering rule stands, and `Issued` and `Clicked` print as local wall clocks._

**Decision:** In the offers export, every date is rendered in the restaurant's timezone —
`Expires` as a bare `YYYY-MM-DD`, `Issued` and `Redeemed` as local wall-clock
`YYYY-MM-DD HH:MM:SS` with no zone suffix. The customers and leads exports keep raw UTC ISO
timestamps (`csvDate`). The split is per column, decided by what the value means, and `csv.ts`
carries one helper for each rendering.

**Context:** An offer expiry is stored as the last millisecond of a local day
(`offerExpiresAt`), so for any US timezone the stored instant falls on the _next_ UTC calendar
day. The export originally rendered it with `toISOString()`: an offer the owner set to end
August 15 in New York exported as August 16, and a redemption from the evening of the 15th sat
next to it looking like it was honored a day after expiry. The admin pages had already settled
this — "dates belong to the restaurant, not to whoever is looking at them" — and the export is
the same reader with a different file format.

`Issued` and `Redeemed` are genuine instants, not owner-picked dates, so UTC would be _correct_
for them — but a UTC timestamp in the column next to a local date reintroduces the exact
misreading the local date fixed (redeemed "Aug 16T03:30Z", expires "Aug 15"). Within one export
every date column shares the restaurant's clock, and the wall-clock format is
spreadsheet-parseable where an ISO string with `Z` is not. The cost is the DST fall-back hour:
two instants an hour apart print identically there, and a re-sort on the column can disagree
with the true order. Accepted — one ambiguous hour a year against an off-by-a-day in every row.

One expiry writer is _not_ end-of-local-day: the cancel sweep retires a stopped broadcast's
undelivered offers at the sweep instant (§20). A bare date for those would assert a day of
validity the guest never had — the exact dispute an export settles — so `Expires` prints the
local date-time whenever the stored instant is not the end of its local day.

The customers export goes the other way on purpose. Its timestamps are signup and
consent/opt-out instants — audit evidence for exactly the disputes where "which day was it in
whose zone" is the question — and none of its columns is a calendar date someone picked. The
leads export has no restaurant to borrow a zone from at all. Both keep `csvDate`'s
unambiguous UTC `Z`.

The renderers ride §21's Intl boundary: `dateInZone` and `dateTimeInZone` in
`src/lib/server/time.ts` read wall-clock parts through `$lib/wall-clock`'s `partsInZone`, so an
unusable stored zone degrades to UTC in the export the same way it does in a render.

**Consequence:** `offerCsvRows` takes the restaurant's timezone; anyone adding a date column to
an export must decide which rendering it gets rather than defaulting to `toISOString()`. The
regression spec pins the boundary case: an expiry stored at `03:59:59.999Z` on the 16th exports
as the 15th.

---

## 23. SMS sends for every restaurant, from one shared toll-free sender

**Decision:** `campaign.channels` decides whether a campaign texts, and `restaurant.isDemo`
decides nothing about sending at all. Migration 0019 set every restaurant's welcome campaign to
`'both'`, and newly provisioned ones are created that way. Every text still leaves from the one
verified toll-free number, shared by all restaurants, with the restaurant's name as the first
thing in the message body.

**Context:** SMS was demo-only, and §1 records why: a real restaurant's public, unauthenticated
signup POST would have become a metered spend surface before consent handling was proven, and
before there was a verified sender to send from. Both halves of that have now happened. Toll-free
verification came through, and the consent side was never demo-specific — the signup form has
asked for a phone number, validated it to E.164, and taken TCPA-disclosed SMS consent for every
restaurant since it shipped (functional spec §1). The list to text was already there; only the
gate was missing.

Two answers to "does this restaurant text?" existed — `restaurant.isDemo` in the signup action
and `campaign.channels` in the database — and the column's own comment assigned whoever turned
SMS on the job of reconciling them. This is that reconciliation, and it went to the column: the
question is per campaign, not per restaurant. A restaurant that wants its welcome text but not
its birthday texts is the normal case, and `isDemo` cannot express it.

**Sharing one sender is the part with teeth.** Twilio enforces STOP against the _number_, so a
guest on two client restaurants' lists who replies STOP to one has stopped both — a guest can
silence a restaurant that never texted them anything they objected to, and no amount of care in
our own code changes it. Sender identity is likewise CustomersFly's number rather than the
restaurant's, which is why every SMS template leads with the restaurant's name: the brand line is
the only identification the guest gets. The alternative — per-restaurant senders, each restaurant
registered as its own brand — is real work per client and real cost per number, and it buys
separation we do not need at this client count. It stays on the Phase 3 list, and it is the thing
to do first if a guest ever reports being silenced by a restaurant they never heard from.

**What it costs beyond that:** the spend ceiling moved from "the demo, capped at 100 a day" to
every restaurant, capped per restaurant and globally (`src/lib/server/sms/limits.ts`). Those
numbers are now the whole of the blast radius, and they are checked in code rather than at
Twilio — a Twilio-side spend alert is a manual step in `provisioning.md` for that reason. The
demo keeps its own 100/day per-restaurant cap: its form is the one public surface that texts
strangers on demand, and folding it into the ordinary 500 would have quintupled the old public
ceiling as an unstated side effect (the email limits make the same demo-vs-real split). Budget
tokens are refunded whenever a consume leads to no Twilio call — the global arm refusing after
the restaurant arm charged, a claim lost to a concurrent sender, a pre-send re-check saying no —
because a counter inflated by refusals eventually locks a restaurant out of a window it never
spent (`refundRateLimit`; the sequence also notes an exhausted restaurant per pass rather than
re-asking per row). One sharp edge is accepted and named: the welcome text is the one send with
no "still owed" semantics — `isNewCustomer` forbids a second attempt — so a budget refusal there
is ledgered as a `failed` row for the admin retry worklist rather than silently dropped, while
the abuse caps (per-phone, per-IP) still write nothing.
Webhooks were **deliberately not** done as part of this: §1's cost — Twilio accepting a message
is all we ever learn, so a row can read `sent` for a message a carrier dropped — is now paid at
every restaurant rather than one, and it is paid knowingly. That is the follow-up, not an
oversight. Until it lands, a Twilio request-level 429 is the one transient failure we _can_ see,
and both send paths release the claim and refund the tokens for it rather than settling `failed`
— the same rule the email leg applies to Resend 429s, because a `failed` row excludes its
recipient from the run forever (§11). A timeout is deliberately still `failed`: the POST may
have been accepted before the abort, and releasing that claim could text the guest twice.

**The reminder and the review request get their own column.** They are stages of the issuing
campaign — `kind` is the stage, not the campaign (§6) — so `campaign.channels` cannot express them
separately, and flipping welcome texts on would otherwise start texting reminders four days later
as a side effect nobody asked for. `campaign.sequence_channels` was that second knob, defaulted to
`'email'`. The alternative was letting the reminders follow the welcome text, which is one column
fewer and a different product: the welcome text is asked for at the moment a guest hands over their
number, and a reminder is not.

> **Amended by §30.** The same argument later split that knob itself in two —
> `reminder_channels` and `review_channels` — when the two stages' defaults needed to point in
> opposite directions. The reasoning here stands; only the column count moved.

**Consequence:** turning a campaign's texts on or off is a column write, and there is one place
to look. `sendsSms`/`sendsEmail` in `src/lib/server/sending.ts` read it, because 'both' means two
values and the reader that tests only one sends nothing to half its list without failing. The
signup gate is covered by `src/routes/[slug]/vip/sms.spec.ts` — the old `isDemo` gate had no test
at all, which is how a removal-by-accident would have looked exactly like this
removal-on-purpose.

**What would change the answer:** a client whose guests overlap another's badly enough that the
shared STOP list becomes a support problem, or volume that makes per-restaurant sender
registration worth its cost. Either sends us to per-restaurant senders, and both make §1's
webhook work worth doing first.

---

## 24. A review-request text links through our own redirect, not to Google

_Amended by §40, the tracked-ordering-links entry (2026-08): `/go/{token}` is a second redirect
built on this one's pattern — same token reuse, same 302 — so "a shortener with exactly one entry"
below is no longer literally true. Unlike this route, `/go` also writes (the click stamp); the
reasoning here otherwise stands._

**Decision:** The review-request **text** carries `{origin}/review/{offer token}`, a route that
302s to the restaurant's `googleReviewUrl`. The review-request **email** still links straight to
Google.

**What forces it:** every other variable part of an SMS can be given up when the budget runs out —
an offer description is trimmed, a greeting drops the guest's name — but a URL cannot. A truncated
link is a dead link, so it is all-or-nothing, and a Google review URL is neither short nor
predictable: `https://g.page/r/<opaque>/review` is the tidy form, and the ones restaurants actually
paste in run past ninety characters with query strings attached. One of those, plus the restaurant's
name and the STOP notice, does not fit in 160 characters — so without this the message would either
be billed as two segments or have no room for the ask itself, and which of those happened would
depend on what a particular restaurant had pasted into a field months earlier.

The redirect makes the length a constant: 32-character token, fixed prefix, ~70 characters on any
deployment. That is a length a template can be assembled against, which is what the whole
one-segment discipline requires.

**Why the offer token rather than a new one:** it already exists, is already unguessable, and is
already the guest's. A second kind of token would be a second thing to mint, expire and revoke, for
a destination that is a public web page — there is nothing here to protect in the way `/unsubscribe`
has a real credential to protect. The route only resolves and never writes.

**What it costs:** a click that used to reach Google directly now depends on our Worker being up,
and the redirect is a place a guest could land months later when the restaurant has changed its
review URL — which is why it is a 302 rather than a 301, so nothing is cached past an edit. A
cleared `googleReviewUrl` 404s, which is honest: there is nowhere to send that person.

**What would change the answer:** per-restaurant sender registration (§23) does not affect this,
but a link shortener that we already run for other reasons would — this route is a shortener with
exactly one entry in it.

## 25. The reminder window is three days wide, and the sequence drains it under a budget

_Superseded in part by §40, the tracked-ordering-links entry (2026-08): the reminder now selects unclicked rather than unredeemed offers, and the review stage selects first clicks one to three days old rather than redemptions; the window widths, the drain loop and the budget stand._

**Decision:** the reminder stage selects offers issued four to _seven_ days ago rather than four to
five, and both stages now page through their window until it is empty or the run's budget is spent
(`SEQUENCE_BUDGET`, `SEQUENCE_DEADLINE_MS` in `src/lib/server/sequence.ts`), instead of sending one
fixed page per kind per tick.

> **Amended by §29.** This section originally ended "the review-request window stays one day wide",
> and reasoned from that in two places below. The review request is now sent by the redemption
> itself, and its window is a two-day backstop running right up to `now`. The paragraphs marked
> below are superseded; everything about the reminder stage, the drain loop, the throttle and the
> budget stands unchanged.

> **Amended by §30.** Broadcast-issued offers no longer enter the reminder window at all, which
> removes the 2,000-at-one-instant flood this section was sized against. The width, the drain loop
> and the budget stay anyway: birthday cohorts still arrive concentrated — one morning tick per
> timezone — and the budget-and-deadline logic is what bounds every run regardless of who is in
> it. Do not shrink the window or the budget on the grounds that the flood is gone.

**What forces it:** the old shape had a hard ceiling nobody had multiplied out. One page of 15 per
kind, one page per hourly tick, is 360 reminders a day across every restaurant on the system — and
the window was 24 hours wide, so a cohort had exactly those 24 ticks and no more. That is ample for
the trickle of organic signups the sequence was written for, and wrong the first time a broadcast
runs: an offer-drop to 2,000 guests issues 2,000 offers at one instant, all of which become due at
the same instant four days later. 360 got their reminder and 1,640 aged out.

The failure was invisible, which is the part that mattered. An offer that ages out has no `message`
row at all — not a failed one — so it appears nowhere: not in the run summary, not in the logs, and
not on the admin retry worklist, which lists `failed` rows by design (§12). The system reported
success every hour while dropping four fifths of a send.

**Why looping was safe to add:** nothing about the claim needed changing. `claimMessage` writes the
row _before_ the send and any existing row blocks it, and `stillOwed` refuses to select an offer
that already holds a row for that stage and channel, so each pass sees strictly fewer rows than the
last and no guest can be reached twice. What a loop has to add is what the claim cannot promise:
that every pass _moves_. Two stops do that —

- a **short page** means the window's tail, so there is nothing left to ask for;
- **nothing claimed off a full page, and nothing learned** means every row was blocked by something
  the run cannot clear — a claim another pass holds, a consent flipped since the select. The next
  page would be the same rows. Any claim at all, even one settled `failed`, counts as movement,
  because `stillOwed` then stops selecting it.

**Debt on a blocked channel must leave the query, not just the send.** This is the part that took
three goes to get right, and the failure is worth stating exactly because it looks like it is about
texting and is really about _email_.

A text the run will not attempt — Twilio refused on its own rate limit, or the restaurant has spent
its day's SMS budget — leaves its row owed. An owed row is selected again by the next pass, and
being the oldest it wins the age-ordered page. Fifteen such rows are a whole page, held against
everything behind them: the younger offers never get selected, including plain _email_ to entirely
unrelated restaurants. One 429 was enough to cap a run at a single page of mail. `stillOwed`
already refused to select SMS-owed rows when the environment has no Twilio secrets, with a comment
saying precisely this would happen; the throttle and the spend cap are the same fact learned at run
time, so they belong in the same place. The SMS arm is now dropped for the rest of a throttled run,
and exhausted restaurants are excluded from it one at a time.

That exclusion alone still was not enough, and the spend-cap case is where it showed: the cap is
refused _before_ the claim, so the first page claims nothing, and the no-progress stop ended the
stage one query before the narrower page it had just earned — nothing sent at all. So a pass that
learns something does not count as a pass that failed to move. It is not a hole in the termination
argument: a throttle flips once and the exhausted set only grows, both bounded, and each one
permanently removes a class of rows from every later query.

**The stop a Twilio throttle does _not_ get.** Ending the _stage_ on the throttle flag was the first
attempt, and it was wrong for the same reason: the flag is per run, not per restaurant or per
channel, so one restaurant's 429 ended the email drain for every restaurant sharing the tick.
Verified rather than theorised — one texting restaurant plus one email-only restaurant with 25 due
guests sent 15 emails instead of 26. With the debt out of the query there is nothing left to stop
for; the stage simply reaches an empty page.

Which leaves one honest gap: a stage that finishes clean while every SMS-owed guest is still owed a
text. `stopped` cannot say that — the stage did drain what it could see — so `RunSummary.throttled`
does, and the cron log carries it. `sequence-sms.spec.ts` pins all of it: exactly one provider call
on a throttle, a second restaurant's emails unaffected, a full page of throttled debt not blocking a
younger email row, and the spend-cap twin of the same.

**Why three days and not more:** the loop alone does not fix it. A cohort of 2,000 is not sendable
in one tick at any budget this endpoint can afford — it shares ~90-100s of wall clock with the
birthday job, the demo purge and the review refresh — so the window has to be wide enough for the
drain to work across ticks. Three days is ~72 passes. _(Superseded in part by §29: this paragraph
went on to argue the review window stays a day because redemptions arrive spread out and a review
request decays fast. Both facts still hold — the decay argument is now served by sending at the
redemption rather than by a narrow window, and the arrival rate, which is what the flooding argument
was about, has not changed.)_

**Why the budget is charged in cost:** an email leg is ~4 subrequests and a text ~6, since the SMS
spend cap costs two upserts on top. Counting recipients instead would let a sequence texting both
stages spend half again what the endpoint budgets for it — the same reasoning the birthday job's own
`BIRTHDAY_BATCH` is spent by, and now the sequence has the same lever: turning texts on shortens the
run rather than doubling its bill.

**Review requests go first, but may not take more than three quarters.** Ordering matters because the
two stages share the budget, and reminders are what a broadcast floods: going first they would spend
the run before a single review request went out, and reviews have the less forgiving window. (Since
§29 that is truer, not less so: every review request this job selects is already a send that should
have gone out at the redemption and did not.) But first is not the same as all. Redemptions arrive spread out, so the review stage
cannot flood the way a broadcast does; what it _can_ do is take a share of every tick, and the
reminder stage has no room for a share to be taken. A 2,000-guest cohort on both channels needs
~2,300 units' worth of the window against 168 x 72 available, so a redemption wave skimming a tenth
of each tick pushes that cohort's tail past day 7 — unsent, unrecorded, exactly the failure this
section exists to end, arriving by the other road. The reserve turns the reminder stage's worst case
into a number: never less than a quarter of every run. It is a share rather than a constant so a
smaller budget still splits, which is also what keeps it testable.

**A quarter of _both_ currencies**, and the first version got this wrong in a way worth keeping on
the record, because the guarantee it bought was real and worthless. Only units were held back, while
the two stages went on sharing one deadline. An email costs a single unit and half a second of
pacing, so on an email-only sequence — which is what `reminder_channels` defaults to, the common
case — the clock runs out long before the budget does. At the 35-second deadline this shipped with,
~70 review emails spent the whole clock while ~26 units sat nominally reserved, and the reminder
stage opened on an expired deadline and sent nobody anything. Reserving one currency is reserving
neither. What the reminder stage is actually promised is whichever runs out first — at today's
60-second deadline and 168-unit budget, ~15s is ~30 mails at `GAP_MS`, or ~15 guests on both
channels, against 42 units' worth of 42 and 14 — so the clock is the promise for a mailing sequence
and the floor is the promise for a texting one.

Both are checked **per leg, against what the leg could at worst cost**, rather than per recipient
against what it turned out to cost. A leg can only be charged after it runs, since only then is it
known whether it claimed anything — so affordability has to be decided the other way round. Checked
per recipient, a guest on both channels costs three units and could begin with one left: two units
over, enough to cross the reserve the paragraph above promises and to finish a run reporting itself
clean while past the ceiling. Stopping between a guest's two legs costs nothing — the text goes
unclaimed and the next tick still owes it — which is the same state a throttle leaves behind.

**The drain needed indexes of its own.** Re-querying after every page turns one query per kind per
hour into up to ~98 an invocation, and both of them are _global_ — every restaurant at once,
windowed on a date and ordered by it. `offer_restaurant_issued_idx` cannot serve that: it leads with
`restaurant_id`, so a scan naming no restaurant gets no range out of it, and `redeemed_at` had no
index at all. Unindexed, each pass was a scan of the whole offer history plus a sort — read the
plans and the dates appear as a `Filter` under a `Sort`, not as an `Index Cond`. That was survivable
at two queries an hour and is not at a hundred and seventy, because the scans come out of the same 60 seconds
the sends need: a slow query here is not latency, it is guests who do not get mailed.

So `offer_unredeemed_issued_idx` on `(issued_at) where redeemed_at is null` and `offer_redeemed_idx`
on `(redeemed_at) where redeemed_at is not null`, ordered to match the `order by` so a page costs a
range seek and no sort. Partial on the state each query already requires, which is what keeps them
cheap — and the review one small, since redeemed offers are the minority. `schema.spec.ts` plans
both with `enable_seqscan = off` and fails on a `Sort`, so the next change to either query has to
notice.

**What it costs.** A reminder can now arrive as late as day 7 rather than never, which is the trade
— late is worth more than absent for an offer that has not expired. `RunSummary.due` counts rows
_selected_, so a row a pass could not progress is counted again by the next one; `claimed` is the
field that counts each guest once. And the honest limit: a cohort on both channels beyond roughly
4,000 still partially ages out, because 168 units at 3 per guest is ~56 guests a tick over 72 ticks
— and that figure is the _ceiling_, assuming the review stage is quiet. It is the reserve, not the
ceiling, that a busy tick is measured against: ~14 both-channel guests a tick, ~1,000 a cohort, or
~30 email-only ones a tick, ~2,160 a cohort — guaranteed whatever the review stage does. Email-only,
the ceiling is the deadline at ~120 sends a tick, or ~8,600 a cohort.

Those numbers roughly doubled when the birthday automation moved to its own schedule, which is the
lever the paragraph below used to name as the next step. Nothing about the drain changed; it was
simply given more of the hour. The 2,000-guest cohort that forced this section now fits inside the
_guaranteed_ figure on email and inside the ceiling on both channels.

**A correction, because the first version of this section reasoned from a dead number.** It said the
lever was not a bigger budget, on the grounds that the endpoint had only ~160 subrequests of
headroom. That was measured against Cloudflare's ~1000 per invocation, which Cloudflare retired in
February 2026: the paid-plan default is now 10,000, raisable to 10M via a `limits` block neither
Worker sets. The endpoint spends ~840. Subrequests are not scarce here and have not been for months.

What survives the correction is the conclusion, for a different reason: **the wall clock is the
binding constraint**, not the subrequest count. The cron Worker's outbound fetch gives up at ~90-100
seconds and the three deadlines already sum to ~80. And `SEQUENCE_BUDGET` turns out to be matched to
its deadline rather than to subrequests — 96 units was 32 both-channel guests, which at `GAP_MS` was
32 of the 35 seconds it then had, so raising it alone would have bought nothing. (Both numbers have
since moved, to 168 and 60; the relationship between them is what was worth keeping, and it was.)
That the number was right for a reason
nobody had written down is luck, not vindication; the batch sizes in the drain's own section (above)
were derived the same way and have not been re-checked against the current limits.

**The loss is now counted, which is the part §25 originally left open.** The failure that made this
section necessary was not that offers aged out — it is that nobody could tell. `countAgedOut` closes
that, and the two decisions inside it are the whole of it.

It borrows the _sender's_ rule rather than a second one written to resemble it: the same joins, the
same `stillOwed`, the same demo, pause and expiry checks, with only the date range moved to a band
below the window's lower bound. That is the `owedOn` / `countRemainingRecipients` discipline from
the broadcast side — a count that answers a slightly different question than the send it describes
is worse than no count, because it will be believed.

The exception is deliberate and is the one thing a future edit will want to "simplify": the counter
builds a **pristine** `SmsPassState` instead of taking the run's. `stillOwed` drops the SMS arm once
a run has been throttled, which is right for choosing what to send next and exactly wrong for
counting what was lost — a guest whose text died to a 429 and who then aged out _is_ the loss.
Sharing the run's state would silently subtract precisely the cases worth reporting, and every other
test in the file would still pass. One in `sequence-sms.spec.ts` would not.

**It is a rate, not a ledger.** The band is three hours rather than the hour between ticks, because
Cloudflare promises cron triggers eventually rather than punctually: a band one tick wide would miss
an offer on a late tick and count one twice on an early one. Three hours means consecutive runs
overlap and the same offer can be counted up to three times. It answers "is this happening", which
is the question, and not "how many", which it must never be read as.

Surfaced three ways, none of them a new table: `RunSummary.agedOut` in the summary the cron logs
(`null`, not `0`, if the count itself failed — those are different facts); a `console.warn` per
non-zero stage, `warn` and not `error` because nothing has broken; a zero-suppressed line on the
admin dashboard's Scheduled jobs card, recomputed over 24 hours by the same function; and an email
to the platform address, cooled down to one every six hours through `consumeRateLimit` — a
fixed-window counter over a key being exactly what that is, and the `rate_limit` table already
existing for the SMS spend caps. Nothing is persisted, because the number is derivable from `offer`
through the indexes above, and a written-down counter is a second source of truth that can disagree
with the rule that produced it.

**What would change the answer:** a restaurant with a list big enough to exceed that capacity. The
lever was time, and it has been pulled: the birthday automation moved to its own hourly schedule at
`:37`, which took ~30 seconds of wall clock off the sequence's invocation and let its deadline go
from 35 to 60 seconds and its budget from 96 units to 168. That is the whole of the doubling above,
and it is worth being clear that nothing about the sequence itself got faster — it was given more of
the hour, which was the only thing left to give it.

What remains, in order of how much it buys: the review refresh is the one job still sharing that
invocation with no ceiling of its own, so it is both the next unbounded surprise and the next
candidate to grow one or move. Beyond that, reminders for a broadcast cohort are a plausible thing
to hand to the fan-out engine one day, since a broadcast's offers already have a run; that would
replace the window with a ledger and make this section moot.

## 26. Migrations run in one transaction, so an index build gets an escape hatch rather than CONCURRENTLY

**Decision:** index migrations are written `CREATE INDEX IF NOT EXISTS`, fused with a `lock_timeout`
that is reset before the migration ends, and the concurrent build — if one is ever needed — happens
by hand before the deploy rather than inside the migration.

**What forces it:** `drizzle-kit migrate` resolves to `drizzle-orm/neon-serverless/migrator` →
`PgDialect.migrate`, which wraps **every pending migration and every statement in a single
transaction**. Postgres refuses `CREATE INDEX CONCURRENTLY` inside a transaction block, so the
obvious answer to "this index will lock a big table" is simply unavailable. It is not a matter of
preference or of a flag we have not found: there is no per-migration opt-out in this version, and a
migration that tried would fail `npm test` first, because the suite migrates PGlite through the
identical code path.

**Why not switch runners to get it.** Installing `pg` reaches a dialect that could run statements
outside a transaction, and that trade is bad in this pipeline: production migrates _before_ the new
code deploys, so an all-or-nothing migration is what keeps a failure from leaving the database in a
shape the old code does not understand and the new code has not shipped for. Partially-applied
migrations are a worse problem than a locked index build, and we would be buying one with the other.

**So the hatch goes the other way round.** `IF NOT EXISTS` means an operator can build the index
concurrently by hand first and let the migration find it already there. The runbook is in
provisioning.md, and it carries the two checks that make the hatch safe rather than merely
convenient — a `CONCURRENTLY` build that fails leaves an **invalid** index that `IF NOT EXISTS` will
skip, and `IF NOT EXISTS` matches on the name alone, so an index with the right name and the wrong
definition passes the migration and leaves the queries slow. Neither is visible to the suite's plan
tests, which only ever see PGlite.

**The fuse is not the fix, and the comment in the migration says so.** `lock_timeout` bounds the wait
to _acquire_ the lock, never the build. It guards the case that actually hurts — queueing behind
some long transaction while every signup's offer insert piles up behind us — and does nothing about
a build that is simply slow. Five seconds, so no ordinary concurrent write can fail a deploy. It is
`SET LOCAL`, which lasts the whole shared transaction and therefore fuses any other migration
applied in the same run; that is wanted, but it is reset explicitly on the last line so a later
migration that genuinely needs to wait is not silently limited by a decision made in another file. Three
guards in `meta.spec.ts` hold it up: `CONCURRENTLY` reaching a migration at all, a `lock_timeout`
that is never put back, and a new migration creating an index without `IF NOT EXISTS` — the last
because `db:generate` does not emit it and the runbook's whole no-op step depends on it. That third
guard is also the one that proved the class of bug a negative assertion invites: it passed for its
first hour while matching nothing at all, because a stray control character had replaced a word
boundary. It now checks its own pattern against four literals before trusting its silence.

**Hand-editing a generated migration is legitimate here, and worth writing down because it looks
wrong.** drizzle records a sha256 of each migration file and never reads it back — the "has this
run?" test compares recorded timestamps only. So an edited file is not detected, which cuts both
ways: it is safe to edit one that has _not_ been applied anywhere that keeps its data, and it is a
silent lie to edit one that has. `0022_sequence_due_indexes.sql` was edited before merge, while
production had never seen it. Five earlier migrations carry hand-written statements for their own
reasons (§6's backfill, §7's ledger move), so the practice is established; the precondition is the
part that is easy to lose.

**What would change the answer:** drizzle gaining a per-migration "no transaction" marker, which
would let `CONCURRENTLY` live in the migration where it belongs. Failing that, a table big enough
that the hand-apply becomes routine rather than exceptional is the point to reconsider whether
migrations should run through something other than `drizzle-kit`.

## 27. The dev seed proves ownership with a campaign row, in a type outside the documented domain

`scripts/seed-dev.ts` deletes and rebuilds its fixture restaurant on every run, and identifies it by
a marker: a `campaign` row with `type = 'seed-fixture'`, whose `body` carries the `user.id` of the
one owner account the run created. Both halves look wrong on purpose. The type is outside the
documented `'welcome' | 'broadcast' | 'birthday'` domain, and `body` is a broadcast's message text
carrying a user id.

**The obvious approaches were a column or a naming convention, and both were rejected.** A column
(`restaurant.isSeedFixture`) means a migration and a production schema carrying a dev-only concept
forever. Identifying the fixture by its slug is what the first version did, and it is not
identification at all: the slug is an ordinary restaurant name, `DATABASE_URL` points wherever
`.env` says, and a wrong environment file would have deleted a real restaurant wholesale. Likewise
the owner was first found by "every `role = 'owner'` member of the fixture" — which describes anyone
granted a look at it, and would have deleted a real owner's account, sessions and other memberships
by cascade on the next reseed. A marker the script writes is the only thing that cannot describe
somebody else's data.

**A campaign row is safe because every consumer filters `type`.** Each query on `campaign` names
`'broadcast'` or an `AUTOMATION_TYPES` value, so the marker is never listed, sent, counted or
previewed. The seed refuses to delete a restaurant without the marker, with deliberately no
override flag — a waivable guard is advisory, and advisory is the same as absent.

**What would change the answer:** a CHECK constraint on `campaign.type`. Adding one without
including `'seed-fixture'` (or moving the marker elsewhere first) breaks every dev database at
migration time — the rows exist only where the seed has run, so production would pass and dev would
fail, which is the confusing order. If the marker ever needs to move, the seed's `wipe()` is the
one reader.

## 28. An unset average check falls back to the restaurant's own recorded checks

_Superseded by §40, the tracked-ordering-links entry (2026-08): check amounts, revenue reporting and the average check left the product with redemption — no surface prices anything any more._

Revenue on the dashboard is the recorded checks plus every _other_ redemption priced at the
restaurant's average check (functional spec §6). That average is an ordinary column an admin fills
in at provisioning, it defaults to `0`, and nothing requires it.

At `0` the estimate collapsed to the recorded half, and the tile presented that as the answer.
This is not a rounding problem. Most redemptions never get an amount typed in — staff ring the
guest up and move on — so a restaurant recording one check in five was shown a fifth of what its
returning guests actually spent, under a label reading "Revenue from returning VIPs". The number a
retention product exists to prove was the number most likely to be wrong, and wrong downward.

**So an unset average is derived from the restaurant's own recorded checks.** Not a house figure
and not a sector average: the checks this restaurant has actually rung up are the best available
evidence for the ones it did not record, they cost a single query, and the estimate improves on its
own as staff record more.

### A configured average always wins

It is the owner's own number, and it covers every cover rather than the self-selected ones staff
bothered to type in — a lunch-heavy sample would drag a derived figure below what the restaurant
knows its average to be. More practically, an estimate that silently disagreed with the figure on
the owner's own setup form is the harder of the two to explain. The derivation is a fallback, never
an override.

### Three recorded checks, or nothing

One $9 dessert check applied to two hundred unrecorded redemptions is not an estimate, it is a
rumour with a currency symbol, and the headline would swing by multiples as the second check landed
— a number moving for reasons the owner cannot see is worse than one that admits it is incomplete.
`MIN_DERIVED_CHECKS` is 3. It is not a statistical threshold; it is the point at which one outlier
stops being the entire answer. Below it the figure is the recorded half and the page says so.

### The sample is restaurant-wide, while the figures it feeds are not

The dashboard's totals are scoped to the welcome campaign and a campaign page is scoped to its own
campaign, but the sample behind the average is every check the restaurant has on file. The average
check is a fact about the restaurant, not about a campaign. Scoping the sample the way the totals
are scoped would let a restaurant whose recorded checks came in mostly through broadcasts fall
under the threshold with hundreds of them in the table.

### The provenance travels with the number, because the copy is not the same

"Estimated at your $40 average check" is a claim about a figure the owner gave us. The identical
sentence about a derived one puts words in their mouth. So `effectiveAvgCheck` returns a source —
`configured`, `recorded`, `none` — and the surfaces branch on it rather than on `cents > 0`. The
sample size rides along so the page can say how thin the evidence is.

### Every surface prices at the same average

The tile, the revenue chart under it, the campaigns list rows and each automation's own results
panel all take `effectiveAvgCheck(rest).cents`. This is load-bearing rather than tidy: the tile is
the sum of the chart's bars, so a chart still estimating at the unset `0` would not add up to the
number above it, and a campaigns list disagreeing with the page each row opens is two answers to
one question inside one product. Two tests pin it — one summing the chart to the tile, one
asserting the automation page and `ownerStats` return the same `avgCheck` and the same
`estimatedCents`.

**What would change the answer:** making the average check required at provisioning. The fallback
would still earn its place for the restaurants already on the system without one, but the `none`
state would stop being reachable for new ones. Note also that this reads `offer.check_amount_cents`
with no `redeemed_at` filter, like every other reader of that column — safe only because an amount
cannot exist without a redemption (the redeem page and the admin override both require one, and
undoing a redemption clears the amount with it). A writer that broke that invariant would put
phantom checks into the average.

## 29. The review request is sent at redemption, and the hourly window is its backstop

_Superseded by §40, the tracked-ordering-links entry (2026-08): the review request now follows the guest's first click on their ordering link by one to three days, sent by the hourly job alone — there is no redemption and no inline send anywhere._

**Decision:** `sendReviewRequestNow` runs inline in the `redeem` action
(`src/routes/redeem/+page.server.ts`), awaited, before the response. The hourly stage in
`sequence.ts` keeps running, with its window widened to redemptions in the last two days and its
upper bound moved to `now` — from trigger to backstop.

**What forces it:** a review request is worth most while the guest still remembers the meal, and
the redemption is the one event in the system that knows a visit happened at the instant it
happens. Waiting a day for a poll to notice threw that away for nothing: the offer was already
sitting there with `redeemed_at` written on it.

**Why inline and awaited, not a background task.** The same argument as the welcome send at signup
and the sign-in OTP: a send handed to `waitUntil` is a send whose failure nobody records. This
codebase has no background-task path anywhere for exactly that reason — `auth.ts` refuses one in
writing. The redeem POST is already a database write the staff phone waits on; the send adds ~3
statements and one provider call on the email leg, or `max(email, sms)` when both are on, since
the two legs run concurrently and unpaced. `GAP_MS` protects Resend's per-team rate from a fifteen
-row batch and has nothing to say about one guest.

**The claim is what makes two triggers safe, not the clock.** Both paths go through
`claimMessage`, whose `onConflictDoNothing` on `message_scheduled_send_uq`
(`(offer_id, kind, channel) where kind <> 'initial'`) makes "who gets to send" an atomic database
decision. Whichever runs first wins the insert; the other gets `null` back and sends nothing. This
is why the window may run right up to `now` with no settling delay: a redemption at 12:00:30 and a
tick at 12:07 do not race, and adding a grace period would only delay the recovery it looks like it
is protecting.

`recordMessage` — the send-then-record helper the welcome path uses — would have been wrong twice
over here, and it is the obvious thing to reach for. It writes _after_ the provider call, so a
request dying mid-send leaves no row and the backstop mails the guest a second time. And it is an
unconditional insert that swallows its own errors, so on a review request it collides with that
unique index and silently discards the row it just failed to write. The index exempts `'initial'`
on purpose (§6); `recordMessage` is correct on the one `kind` it exempts and wrong on the rest.

**A failed inline send settles `failed`, and the backstop is not allowed to retry it.** Releasing
the claim instead would put a dead address back in the window for forty-eight hourly attempts and
keep it off the admin retry worklist, which is where an attempted-and-failed send belongs (§12).
So the two recovery paths divide cleanly by whether a row exists at all:

| The backstop catches                                   | Because it wrote no row                 |
| ------------------------------------------------------ | --------------------------------------- |
| no email provider configured                           | guarded before the claim                |
| no SMS provider, or the restaurant's daily texts spent | checked before the claim (§18)          |
| a review link added after the visit                    | `canRequestReview` gated before any leg |
| sequence texts switched on after the visit             | no SMS leg was built                    |
| a restaurant unpaused since                            | `isPaused` gated before any leg         |
| the request died before claiming                       | nothing written                         |

A request that died _after_ claiming leaves a `pending` row, which `sweepStale` settles `failed`
within fifteen minutes and hands to the retry worklist. That mechanism already existed and already
covered reminder and review rows; nothing here needed adding to it.

**The `isEmailConfigured()` guard is new and load-bearing.** `deliver` does not check it, because
`/api/cron/messages` refuses to run at all without a provider — a gate the redeem action does not
have, and preview deployments carry no Resend key. Without the guard every preview redemption would
settle a `failed` row, and a `failed` row is a claim: it would block that guest's request
permanently, on the very environments used to test the change.

**Why two days.** Wide enough that a provider outage has ~48 passes to recover in, and bounded
below for the same reason every window is (§25): so a deploy after downtime does not mail an
unbounded history. Widening it does not reintroduce the flooding §25 was about — that argument is
about arrival _concentration_, and redemptions still arrive spread out — while the steady-state
demand on this stage collapses, since it now sees only what the inline send missed.
`REMINDER_RESERVE` therefore stays at a quarter for a stronger reason than before: it normally
costs the run nothing, and the case it exists for is the first tick after an outage, when up to two
days of unclaimed requests arrive at once.

**What it costs, stated plainly:**

- A demo restaurant sends nothing at all. Anyone may redeem there — that is the walkthrough (spec
  §8) — so an inline send would be an unauthenticated button for mailing strangers. The check is
  inside `sendReviewRequestNow`, not at the call site, so there is one answer.
- A guest who redeems at a _paused_ restaurant now waits up to two days for the pause to lift
  instead of one, since the backstop's lower bound is what they fall out of.
- **Undoing a redemption can no longer call the request back.** A mis-scan used to be
  recoverable: `undoRedemption` clears `redeemed_at`, and the cron would then not select the offer
  at all, so nobody was mailed. Now the mail is out before the mistake is noticed. The `sent` row
  survives the undo — deliberately, because the ledger is the record that we mailed somebody and
  deleting it would make the system forget — so a later re-redemption of _that_ offer sends no
  second request. That part is right: the guest has already been asked. The unrecoverable part is
  the first message, and it is the price of sending at the moment of the visit.
- An aged-out review request now means a redemption that got neither an inline send nor
  forty-eight backstop passes. `countAgedOut` is unchanged, but the bar it reports against is much
  higher, and the number should be read as a double failure rather than a busy hour.
- The first tick after deploy sees up to a day of already-redeemed offers that never had an inline
  send. Bounded, drains under the existing budget, and shrinks permanently after that.

**Why the cron keeps its own lifecycle.** Both paths call the same `deliver`/`deliverSms`, which is
where the part no second caller may re-derive lives: claim, re-check, send, settle, and §18's three
SMS rules. What legitimately differs is the run lifecycle — budget, pacing, stage reserve, the
drain loop — which one guest in one request does not have. That is the same division §18 draws for
the fan-out engine: the lifecycle is shared, selection is the caller's. The message _arguments_ are
shared too, in `review-request.ts`, because the email carries the raw Google URL and the text
carries the `/review/{token}` redirect (§24) and that asymmetric pair was already written out at
two call sites before this change added a third.

---

## 30. Each follow-up stage has its own channel column, and each follows only some campaigns

_Superseded in part by §40, the tracked-ordering-links entry (2026-08): the review request now triggers off the guest's link click, one to three days later, with no inline path — the per-stage columns and `STAGE_CAMPAIGN_TYPES` stand exactly as decided here._

**Decision:** `campaign.sequence_channels` split into `reminder_channels` (default `'email'`) and
`review_channels` (default `'both'`), one per stage. And the stages stopped following every
campaign whose offers land in their windows: reminders follow the welcome and birthday automations,
the review request follows the welcome offer alone — `STAGE_CAMPAIGN_TYPES` in
`src/lib/server/sequence.ts`, enforced in the due-queries, in `countAgedOut`, and inside
`sendReviewRequestNow` for the inline path.

**Why one column had to become two:** the defaults point in opposite directions, and one knob
cannot. The review request follows a redemption the guest just made, minutes after they asked for
the offer by text — texting it is the natural continuation, so it defaults on. The reminder is an
unprompted second message days after silence — that is the owner's call, so it defaults off. Under
the shared column those two rode one switch, so an owner could not have the review text without
buying the reminder text, and the default had to be the more conservative of the two — which
silently kept a high-value, low-surprise message off everywhere. The old column's value moved to
the reminder half in migration 0024; review texts turned on everywhere by 0023's default, the same
pre-launch licence 0019 used for welcome texts (there is no production data to ask first).

**Why the stages went type-scoped at the same time:** the due-queries joined the issuing campaign
for its channel column and took whatever type they found. That was invisible-by-default in the
wrong direction: every broadcast and birthday row sat at `sequence_channels = 'email'`, no UI ever
wrote it, and so broadcast-issued offers were quietly getting email reminders and review-request
emails nobody had composed or could switch off. A broadcast is one message by definition — "still
waiting for you" days after a blast is a second campaign nobody wrote. And the review ask belongs
to the first-visit loop the welcome offer opens; a guest redeeming a birthday offer or a blast
offer is a regular already, and asking them for a Google review on every visit is how the ask
wears out. The birthday reminder survives because it is the same "your gift is waiting" nudge the
welcome reminder is, and its page now carries the switch (default off, like every reminder).

**Consequences:**

- The welcome page has three text switches, the birthday page two, and each dialog prices its own
  click: the reminder switch warns about guests already inside the window (the next hourly pass
  texts them), the review switch counts redemptions from the two-day backstop window. One shared
  sentence over two audiences was the bug the split of `sequenceAudience` fixed.
- The page's `hasReminder`/`hasReview` flags and the preview's stage lists are **derived** from the
  constant via `stageFollows`, never written by hand — a mirror kept in sync by comment is how the
  sender and the page drift into disagreeing about whether a stage exists, with every test still
  green because each side pins its own copy.
- The inline gate and the SQL filter are deliberately redundant: `sendReviewRequestNow` checks the
  type itself _and_ `dueReviewRequests` filters on it, because gating only one path would let the
  other reintroduce birthday and broadcast reviews.
- `countAgedOut` applies the same type filter, or it would warn forever about broadcast offers
  that are now deliberately never sent.
- §25's flood driver is gone but its machinery stays — see the amendment there.

**What would change the answer:** a product decision that broadcasts should nudge non-redeemers
(that is a _composed_ second message with its own consent story, not this switch), or evidence
that birthday redemptions are first visits often enough to be worth the ask — either reopens
`STAGE_CAMPAIGN_TYPES`, which is one constant precisely so this stays a one-line policy change.

## 31. The demo lead keeps the phone it was captured with, and a conflict never backfills

**Decision:** `demo_lead.phone` stores the signup form's number normalized to E.164, is nullable,
and is written only on the row's first insert — `captureDemoLead`'s `onConflictDoNothing` stands,
so a returning prospect never adds or changes the phone on an existing row. The notification email
reads the _stored row's_ phone, not the submitted form's, and omits the line entirely when null.

**Why E.164 where `customer.phone` stores raw:** _(`customer.phone` stores E.164 too since §50 —
the number became unique per restaurant, and two spellings of one number must be one row to the
index. Rows written before that keep the raw text.)_ The guest's row kept what they typed because
the number is re-normalized at every send anyway and the raw string is what they recognize on their
own profile. A lead's phone is a callback number read by a human off an email, an admin table, or a
CSV — there is no later send step to normalize it, so the clean value is stored once, at the only
moment the validated form value is in hand.

**Why insert-only:** a null phone is information — it says the lead predates phone collection —
and a backfill would destroy it while attaching a number from a _later_ submission to a lead
recorded earlier under different circumstances. The same rule is why the notification builds from
the stored row: the retry path (a lead whose first notification failed) may be notifying a
pre-collection row, and mailing the team a phone the row does not hold would misreport what we
know. An em dash in the admin table next to a re-submission that plainly carried a number is
therefore correct behavior, not a bug to fix with `onConflictDoUpdate`.

**Known trade, accepted pre-launch:** the lead row outlives the demo customer row that carries
`smsOptedOutAt`, so after the purge window the retained phone has no opt-out marker beside it.
Automated sends to the demo number stay blocked by Twilio's own list; the exposure is human
outreach. If lead follow-up ever becomes automated or high-volume, the answer is a consent
timestamp copied onto the lead at capture — not deleting the phone, which sales exists to use.

## 32. The guest can redeem their own offer, and the safeguard is social, not technical

_Superseded by §40, the tracked-ordering-links entry (2026-08): self-redemption and the hosted offer page are gone — the guest's only act is tapping the tracked ordering link, which `/go/{token}` records._

_Revived in part by §50 (2026-09): guest self-redemption is back, rebuilt on `offer.redeemed_at` for restaurants provisioned with an in-store door, with a ten-minute countdown in place of the two-minute "redeemed N seconds ago" panel. The "accepted hole" below — the token on the signup screen — is closed there for every real restaurant._

**Decision:** the offer page (`/offer/[token]`) carries a `selfRedeem` action: the guest can mark
their own offer redeemed, for every restaurant, with no per-restaurant toggle and no login. The
write and the inline review request run through `redeemOffer` in `src/lib/server/redeem-offer.ts`,
shared with the staff `redeem` action, so the two triggers cannot drift: the same conditional
UPDATE settles who redeemed, the same re-read reports why a redemption was refused, and the same
awaited `sendReviewRequestNow` follows it (§29). The UI is where "in front of staff" lives — a
confirmation dialog that says staff must be watching, and a live confirmation the page shows only
while the redemption is recent.

**Why no auth check:** the unguessable 24-byte token already _is_ the guest's credential — it is
minted at issue, delivered to their inbox and phone, and deliberately never selected onto any
owner or admin surface (`redemptions.ts` and the CSV export both omit it). That last property is
what keeps "owners cannot redeem" (§3 of the functional spec) intact: an owner has no path to any
token, so a guest-side redeem button hands them nothing. Requiring anything more than the token
would mean a guest account, which the system deliberately does not have.

**The token also reaches the signup response, and that is an accepted hole — for now.** A
genuinely new signup is handed its offer token on-screen ("Continue to your offer" on the
confirmation page), before ownership of the submitted email or phone is proven — the demo
walkthrough needs this, and it is the fallback when both welcome sends fail. Since this feature,
that token is redemption authority, so an unauthenticated party can invent contact details on a
real restaurant's public signup page and immediately self-redeem the resulting offer. What that
buys them is metric pollution and nothing else: no food changes hands (staff act on what they see,
and there is no one to see), the review request goes to an address they invented, and the fake
customers were already creatable — unverified single-opt-in signup is a product decision (§1 of
the functional spec), so the signup counts were never tamper-proof; redemptions merely stop being
the exception. The damage is bounded by the signup rate limits, visible in the admin's customer
list, and reversible through the admin's undo. **Accepted pre-launch** because no party has an
incentive: inflated numbers help no competitor, no guest, and no owner. Revisit at launch, or on
the first observed abuse — the fix is to stop returning the token to real-restaurant signups
whenever a welcome channel delivered, leaving the on-screen link to the demo and the
failed-delivery fallback, so the emailed and texted links become the only way to hold redemption
authority.

**Why the safeguard is copy, not code:** nothing technical can prove staff watched the tap. What
the page can do is make the honest case easy to verify and the dishonest one unattractive: while a
redemption is **under two minutes old** the page shows a per-second ticking "Redeemed N seconds
ago" beside the confirmed time; past that it drops to the plain "Redeemed on {date}" badge — the
panel expires on its own even in a tab left open, so the privileged panel always _means_ recent. A
screenshot of a past redemption shows a frozen counter; the live page counts. The window is keyed
to the _stored_ `redeemedAt` (the load returns the redemption's age), not to the action's
transient form result — the threat model only requires that an **old** redemption can never claim
to be fresh, and a threshold on the durable fact gives that while also letting a genuinely fresh
confirmation survive the pull-to-refresh or tab reload that phones love to do at the exact
handover moment. Two subtleties are load-bearing: the server sends an **age, not an instant**, and
the client anchors it to its own clock (`Date.now()` at response time), so a phone clock minutes
off the server still opens at "just now" and visibly ticks instead of opening stale or freezing;
and the success screen renders off that anchor the moment the action responds, so it does not wait
on the post-action load re-fetch that SvelteKit runs afterwards. A guest who taps the button alone
at home simply spends their own one-time offer unwitnessed, which was already possible by handing
the code to staff and walking out — the offer is theirs to waste.

**Why replays and abuse stay bounded:** the conditional UPDATE turns any repeat into a 409 that
reports the true state, and the ledger claim caps review requests at one per offer ever, so the
action gives an attacker nothing to amplify. The rate limits are split by what each protects,
which is deliberately **not** the redeem page's consume-before-lookup shape. That page throttles
before looking anything up because its codes are six guessable characters and the pre-lookup
limit is the enumeration brake. Here the token is 24 random bytes and enumeration is hopeless, so
a pre-lookup limit would only create a denial hole: behind a venue's guest Wi-Fi one NAT'd IP is
_every_ guest in the building, and one person's bogus flood would exhaust the shared budget and
disable self-redemption for the whole room for an hour. Instead the miss path consumes a per-IP
budget (60/hour — junk traffic alone pays it) and the valid path consumes a per-offer budget
(10/hour — a flaky-tap retry fits easily, hammering one token for conditional-UPDATE writes does
not), so bogus tokens can never starve a legitimate guest. The keys also stay separate from the
redeem page's, so the demo visitor playing both roles cannot have their staff-side plays starve
their guest-side ones. The redeem page has since adopted the session half of the same split: a
signed-in device draws a per-user budget (`redeem:user:`), so anonymous junk on the venue's IP
cannot block the counter either — its per-IP pool remains the pre-lookup enumeration brake its
guessable codes require.

**The trade:** no check amount is recorded on this path, so the visit's revenue falls back to the
average check (§28) unless staff later record one through their own page — `recordCheck` only
requires the offer to be redeemed, not that staff redeemed it. And as with the staff path, the
review mail is out before a mistaken tap can be undone (§29); the admin correction worklist is
the recovery, not a recall.

## 33. The downloadable QR is a PNG this repo encodes itself

**Decision:** `src/lib/server/qr-png.ts` writes the PNG by hand — signature, `IHDR`, `pHYs`, one
`IDAT`, `IEND`, CRC32 per chunk — over the boolean module matrix `uqr`'s `encode()` returns, with
`CompressionStream('deflate')` as the entire compressor. No image dependency was added, and none
should be.

**Why not a library:** `uqr` renders SVG only, and every raster library that would do this in a line
— sharp, node-canvas, resvg — is a native binary or a Node-only API. The app is a Cloudflare Worker.
A dependency that cannot deploy is worse than 120 lines of byte plumbing, and the plumbing is
covered by a spec that decodes the file back to a matrix and compares it cell-for-cell against
uqr's, so a transposition or an off-by-one in the scaling fails the suite rather than a guest's
phone. `CompressionStream('deflate')` emits a zlib-wrapped stream, which is precisely what `IDAT`
is defined to hold — the part that looks like it needs a library is a one-liner.

**Why PNG at all, when SVG already existed:** the SVG is for the sign printer, and we hand that to
the printer ourselves. The download an owner reaches for goes into Canva, a phone, a post or a Word
document, none of which take SVG. The admin route keeps SVG as its default (`?format=png` for the
other) so the runbook and any bookmark still mean what they meant; the owner's route serves the PNG
only, because that is the file their use for it needs.

**Three deliberate differences from `qrSvg`,** which is the same code rendered for the screen:

- **Quiet zone 4 modules, against uqr's default 1.** `qrSvg`'s own comment says callers render it on
  a white backing, which supplies the zone. A downloaded file has no backing and lands on whatever
  colour someone drops it onto, so the margin has to be inside the image. A spec asserts the outer
  four modules are white on all four sides, precisely so a later "share the options between the two
  renderers" edit fails instead of quietly shipping codes that stop scanning on a dark poster.
- **Pure black, not `#0c0a09`.** Greyscale cannot express the near-black the UI uses, and on a
  printed sticker maximum contrast is what a scanner wants anyway.
- **A whole number of pixels per module, rounded up.** A module split across a fractional pixel is a
  blurred edge, and a blurred edge at print size is a code a phone gives up on; rounding up means a
  printer may downsample, which costs nothing, rather than upsample, which costs sharpness.

**Why the size is a constant and not a query parameter:** the raw scanlines are `width²` bytes before
deflate, so `?size=8192` is a 64 MB allocation reachable by anyone with a login. 1200px — about four
inches at the 300 DPI the `pHYs` chunk declares — is the module constant, and a caller who needs
another size passes it in code.

## 34. The redeem page's check-amount state is a writable derived, not `$state`

_Superseded by §40, the tracked-ordering-links entry (2026-08): the `/redeem` page and check amounts were removed with redemption itself._

**Decision:** on `/redeem`, the flag that expands the optional check-amount form and the amount the
staff member has typed are writable deriveds keyed on `data.code` —
`$derived.by(() => { void data.code; return … })` — assigned to freely while the device stays on one
offer, reset by the derived re-running the moment it moves to another. Do not "simplify" either back
to `$state(false)`, and do not move the value back into the DOM.

**Why not the DOM:** on every enhanced action response — including `fail()`, where kit's own form
reset never runs — SvelteKit's `applyAction` sets the `form` prop to `null` for one tick before the
real value. The `{#if form?.redeemed}` chain flips away and back, the card remounts, and an
uncontrolled input's value is gone. That is how a rejected save used to eat the amount the staff
member had just typed.

**Why not plain `$state`:** the fix above overshoots in the other direction. A staff phone redeems
all night through client-side navigation, so the page component never remounts, and component state
follows it from table to table. A failed save deliberately preserves the typed amount — so the next
redemption rendered its form already expanded, pre-filled with the previous table's figure, and
auto-focused: one tap on Save recorded it against the wrong visit, which first-write-wins (§ "Undoing
a redemption clears the check amount too") turns into an admin-only correction. `{#key data.code}`
would not help — keying remounts the markup, not script-level state — and an `$effect` that writes
state to reset it is the documented anti-pattern the writable derived (Svelte ≥ 5.25) exists to
replace.

**What guards it:** nothing but this entry and the comment in the component — the suite runs no
component tests, and both failures above shipped past `npm test` and were caught by hand, redeeming
two codes in one browser session.

## 35. The database never sleeps, so the Neon project is on a paid plan

The production Neon compute runs around the clock, and the project is on Neon's **Launch** plan
(usage-billed) rather than Free. Do not "save money" by moving it back to Free: on 2026-08-18 the
site was found returning 500 on every database-backed route, and that is what Free does when the
month's compute allowance runs out.

### What forces this

Neon bills compute by the hour the Postgres server is _running_, not by the query, and its pricing
assumes scale-to-zero: a compute suspends after about five minutes idle and costs nothing until the
next connection. The Free plan's 100 CU-hours a month is generous for a database that sleeps most of
the day and about half of what one needs to stay awake — the smallest compute is 0.25 CU, and
0.25 × 24 × 30 is 180 CU-hours.

Ours does not sleep, and it is the cron Worker that keeps it up. `* * * * *` posts to
`/api/cron/broadcasts` every minute, and every call runs at least three queries whether or not a
broadcast exists — the drain's due-select, the `job_run` heartbeat, and the ring's health check
(§ "A job proves it is alive by writing a row"). Sixty seconds between hits is well inside the idle
timeout, so the compute never suspends; the two hourly jobs alone would have let it sleep fifty
minutes of every hour. The dev branch is a second compute in the same project and adds to the same
meter, but only while someone is running the dev server, a migration or the seed — production's
idle-awake time is nearly all of the bill.

The Worker shipped on 2026-07-27, so August 2026 was its first full month, and the arithmetic says
where it ends: 100 ÷ 6 CU-hours a day is 16.7 days. Neon began answering every connection with HTTP
402 (`Your account or project has exceeded the compute time quota`) on about the 17th; the app
turned that into SvelteKit's generic "Internal Error" page. `/` and `/login` stayed up because they
touch no database, which is the tell to look for.

**Both branches went down together.** Production and dev are branches of one project (README,
"Database migrations"), and the quota is per project — so the outage was reproducible from a laptop
against the _dev_ connection string, which is how it was diagnosed without the production secret.

### The blind spot it exposed

Nothing alerted. The job-health ring (§ "A job proves it is alive by writing a row") cannot see this
failure by construction: staleness is detected by a query and the alert is claimed by an `UPDATE`,
and both need the database that is down. All three jobs failed at once, which is precisely the case
that entry hands to the admin dashboard — and the dashboard is a database-backed page, so it was
returning the same 500. The cron Worker saw every failed response — `post()` logged a 500 sixty
times an hour — into a log nobody watches.

§ 14 rejected an external uptime pinger for _schedule_ health, and that reasoning stands: a green
ping proves the app answers, not that the sequence ran. But "does the app answer, with its
database?" is exactly the question that was open for a day here, and it is one a pinger — or the
cron Worker, which is already outside the database and already sees every response — can answer.
Whatever is added for it must live outside the thing it watches; a `job_run` row cannot report that
`job_run` is unreachable.

### What it costs

A monthly Neon bill in the low tens of dollars at most — 0.25 CU around the clock, plus dev-branch
minutes and a little storage — instead of zero. An always-awake Postgres is the ordinary cost of a
live product; the free tier was only ever viable while nothing polled it.

### What would change the answer

Relaxing the every-minute drain — polling every ten minutes, or having the cron Worker poll only
while a broadcast is actually running, which needs a signal it can read without a query (a KV flag
set when a broadcast is scheduled, say) — would let the compute sleep between the hourly jobs, at
roughly 60 CU-hours a month, under the Free line. That trades broadcast latency (a run would start
up to ten minutes after the owner sent it, and every batch would pay a cold start) for the bill, and
it is a _cost_ lever, not a fix: the moment a real restaurant's guests are hitting signup and offer
pages through the day, the compute is awake anyway. Reach for it if the bill matters, and read § 11
and § 14 first — broadcast throughput is set by the drain's interval (6,000 an hour _because_ it is
every minute), and the sequence's health threshold assumes the drain watches it continuously.

## 36. A 403 from the hook renders `src/error.html`, not `+error.svelte`

An owner who is signed in and opens `/admin` is answered by `handleGuards` in `hooks.server.ts`
with `error(403, …)`, and what they see is `src/error.html` — a static template that repeats the
look of `src/routes/+error.svelte` by hand. The two are a knowing duplicate: change one, change
both. Do not "fix" the duplication by making the hook let the page through so the layout's own 403
can render the Svelte page.

### What forces this

SvelteKit renders `+error.svelte` only for an error raised in a `load`. An `error()` thrown inside
`handle` — or a `+server.ts` — never enters the route tree: on a full-page request it is answered
with the **fallback error page** — `src/error.html` if the project has one, otherwise the
framework's bare built-in — and on a data request (a client-side navigation, or any client that
accepts JSON) it is answered as JSON, which the client then shows through `+error.svelte`. So
`+error.svelte` _can_ display a hook 403, when an in-app link leads to one; the static page is
what the browser's address bar and every bookmark get.
Until this entry the project had none, which is why `/admin` showed "403 This area is for
CustomersFly administrators." in unstyled black-on-white while a 404 showed the branded page with
its "Back to home" button. The repeat of the same check in `admin/+layout.server.ts` never runs for
a non-admin, because the hook has already answered.

The obvious fix is to narrow the hook — let a page GET through so the layout's 403 renders
`+error.svelte`, and keep the hook's 403 for everything else. It was rejected because the hook is
the **only** role guard for the six `+server.ts` endpoints under `/admin` (the customer, offer and
lead CSV exports, the QR PNG, the Places API) and for every form action there; none of them calls
`isAdmin` itself, by design — the hook is the coarse net so that a handler which forgets is not one
typo from public. And `handle` cannot tell a page GET from an endpoint GET: they share the shape of
`route.id`, and an `<a download>` of an export sends the same `Accept: text/html` as a navigation.
Any narrowing either lets an owner download every restaurant's customers, or means adding a check
to each endpoint and demoting the net the hook's comment defends. A static template that looks
right costs nothing in security. Since admins can remove owners (§38), `hooks.server.spec.ts`
pins this: narrowing the guard on an action path now fails the suite instead of waiting to be
noticed in production.

### What it costs

`error.html` cannot reach the app bundle — no components, no Tailwind, no bundled fonts — so its
CSS is inlined, its colours are copied from the tokens in `src/routes/layout.css`, and it renders in
Georgia and the system sans rather than Fraunces and Inter. It follows the app's dark mode by
reading mode-watcher's `localStorage` key with a few lines of inline script. The only dynamic
values it has are `%sveltekit.status%` and `%sveltekit.error.message%`, and SvelteKit says nothing
if either is misspelled, so `src/tests/meta.spec.ts` guards that both are present.

The same page now answers the `/dashboard` 403 for a staff account and any error raised by the
hook itself — a session lookup failing because the database is down, as in § 35 — which were
previously the same bare built-in.

### What would change the answer

If SvelteKit ever lets `handle` render a route's error boundary, or exposes whether the matched
route is a page or an endpoint, the hook could let page GETs fall through to the layout and this
file could go. Until then, a change to the look of `+error.svelte` is a change here too.

## 37. Guest emails carry the restaurant's logo at a slug-named URL, with a text monogram fallback

Every email a guest receives opens with the restaurant's logo, its name in a serif masthead, and
the app's cream-and-amber palette, and every one of them is built by the helpers in
`src/lib/server/email/templates/layout.ts` — `emailShell`, `heading`, `paragraph`, `offerTicket`,
`button`. Five calls in there look like they could be done more simply. They cannot, and this
entry is why.

### The logo URL names the restaurant, not the object, and is built from the request origin

The `<img src>` is `${origin}/${slug}/logo`, through `logoUrl()` in `src/lib/server/logos.ts`,
served by `src/routes/[slug]/logo/+server.ts`. The pages use `/logos/<key>` — the random R2 key,
cached immutably — and the first version of this email did too. That was a real bug: an email is
delivered once and kept for years, and replacing a logo writes a new key **and deletes the old
object**, so every message already in an inbox turned into a broken image the moment an owner
uploaded a new mark. Named by slug, the same `<img>` shows whatever the logo is _today_ — a swap
updates old mail, and a removal serves a 68-byte transparent PNG (hand-encoded; no raster library
runs on workerd, §33) so the masthead goes blank over the still-printed name rather than showing
a broken-image icon. The pages keep the key URL on purpose: they re-render with the new key at
once, so they get the immutable cache, while the slug URL is `no-cache`: kept by clients but
revalidated on every use, answered with a bodiless 304 from R2's own `onlyIf` whenever nothing
changed. An hour of `max-age` was tried first and failed in the first minute of use — the owner
uploaded a new logo and their own automation preview, which renders the real template, kept
showing the old one from the browser cache. Gmail's image proxy may still hold a copy for a while;
that is a delay, not a break. The route reads the row and then the object, and a replace or remove
can land between the two, so on a missing object it re-reads the row once and follows it — to the
new object, or to the pixel — and only 404s when the row still names the missing key; the
interleaving is written out in its spec, since PGlite cannot race.

`origin` is threaded from the request the same way every offer and unsubscribe link already is.
The obvious simplification is the `SITE_URL` constant, which needs no threading. It was rejected
because the object is in **the R2 bucket bound to the deployment that served the request**:
production's bucket and the preview bucket are different (`wrangler.jsonc`), and local dev has a
Miniflare-backed one of its own. A preview's email pointing at production would 404 for any logo
uploaded on the preview, and a local send would do the same. The one caller whose restaurant
select is column-picked (`retries.ts`) had to add `slug` and `logoKey`; every other call site reads
the whole row and simply passes it along. That the buckets differ per deployment is also what §42
had to solve from the other end: a preview's rows are branched from production and name objects
its own bucket never held, so reads fall through to production's while writes stay local. `ReviewRequestContext` carries both rather than a URL
for the same reason it carries `origin` — the context is built before anyone knows which channel
renders.

### A restaurant without a logo gets an HTML monogram, not a placeholder image

The masthead falls back to the restaurant's initial in an amber circle — `monogram()` in
`layout.ts`, the letter from the shared `$lib/monogram`, which the signup and offer pages' fallback
badge (`brand-mark.svelte`) uses too, so the owner's Settings page can promise one fallback and be right — drawn with a table
cell and text, not an image. Hosting a generic placeholder PNG
would be the tidier-looking code. It was rejected because email clients block images by default
(Outlook, many corporate Gmail tenants), so a placeholder image is the one asset guaranteed to go
missing exactly where a real logo does too; text survives. The same reasoning is why the
restaurant's **name is always printed under the mark**, logo or not, and why the logo's `alt` is
the name: with images off, that line is the whole masthead. Platform mail — sign-in codes, invites,
internal alerts — passes `platform: true` and shows the wordmark alone, because a "C" badge would
read as a restaurant called CustomersFly with no logo, and "Powered by CustomersFly" under a
CustomersFly email is not a line worth printing.

### Georgia, not Fraunces

The app's display face is Fraunces; the emails use Georgia. Linking the webfont from Google Fonts
in `<head>` costs one line and was rejected on purpose: Gmail, Outlook and Yahoo strip webfonts,
only Apple Mail and some Android clients honour them, and the result would be two visibly
different emails for one send — the preview in the composer would match neither reliably. Georgia
is on every device and carries a serif masthead well enough. Revisit only if a client we care about
starts loading fonts.

### The palette is a recorded transcription, and the styles stay inline

`PALETTE` in `layout.ts` is a hand-copied hex version of the oklch tokens in
`src/routes/layout.css`, with each entry commented with the token it came from. Email clients do
not understand oklch and do not load stylesheets, so there is no way for the two to share a source;
writing the mapping down where it is used means the drift, when the app theme moves, is visible in
one file rather than discovered in an inbox. Every style is inline and the layout is tables — the
same constraint as before this entry, now with Outlook's particular blind spots worked around
(widths as attributes, the amber rule as a cell, and no `object-fit` — see the next paragraph).

### The logo is `width:auto; height:auto` with both maxima, not a fixed height

Email has no `object-fit`, so there is exactly one way to fit an image of unknown proportions into
a box without cropping or distorting it: leave both dimensions `auto` and set `max-width` _and_
`max-height`, which CSS 2.1 §10.4 resolves for a replaced element while keeping its ratio. The
first attempt fixed `height:64px` and capped `max-width:200px`, which reads the same and is not:
any mark wider than about 3:1 — every wordmark — was squashed to 200×64. The `height="64"`
attribute stays on the tag as Outlook's fallback: its Word engine ignores `max-*` but keeps the
ratio when given a height alone. The dimensions could instead be read from the file at upload and
written into the tag; that would make Outlook exact too, and is the upgrade if it ever matters.

### What it costs

Outlook draws the pill button and the monogram square. The logo is shown un-cropped inside a
240×64 box, so a restaurant whose logo is a wide wordmark gets a wide wordmark — which is what they
uploaded — and the pages now draw it the same way (§57). Every open of an old email is a request
to the Worker and a slug lookup, where the key URL was a CDN hit; the bodiless 304 is the
mitigation. And `templates.spec.ts` keeps its guest
fixtures logo-less by default so that "no raw `<img`" remains a clean proof that a hostile first
name is inert; the logo cases are their own describe. The owner can change the logo themselves
from `/dashboard/{slug}/settings`, which reuses the admin form's store-new → point-row → delete-old
order so a failure can never leave a row referencing an object that is already gone.

## 38. Admins use the owner dashboard through the same guard, not a copy of it

An administrator can open `/dashboard/{slug}` for any restaurant — results, campaigns, settings,
the switcher listing every restaurant — and `requireMembership` answers them by the slug alone.
They are not given membership rows, the admin area did not grow a Results page of its own, and it
no longer has a campaigns page of its own either (see "The campaigns copy went too" below).

### What forces this

The admin area had pages for campaigns, customers, offers and sends, but not the one page the
product is sold on: the owner's results dashboard with its tiles and charts. The account that may
see every restaurant was the only account that could not see any restaurant's dashboard, because
three places — the hook, `requireMembership`, and the `/dashboard` chooser — sent an admin to
`/admin` on sight. That was the right answer while `/admin` had everything; it stopped being one
the day the dashboard existed.

### Why not a Results page under `/admin`

The campaigns surface already proved the shape (AGENTS.md, "Campaigns"): one implementation behind
two URLs, the routes being wiring and the only difference the `resolve` that names the restaurant.
A second dashboard would need a second `resolve` per page and a second layout, and every owner
page added later would have to be added twice or quietly not be. That argument turned out to
apply to the campaigns pair as well, which is why it is now a single URL — below. The owner surface is addressed by
a public slug and already re-checks `requireMembership` on every load and every action (§15), so
it is a single chokepoint: widen _that_ and the admin has the whole surface, including pages that
do not exist yet.

### Why not membership rows for admins

§15 settled that the role says what kind of account this is and membership says which restaurants.
An admin's answer to "which" is _all of them_, and a row per restaurant would be a second copy of
that answer to keep right on every create and delete — drift in a table that is the authorization.
So `requireMembership` looks the slug up directly for an admin and through the join for an owner;
the same 404 for a missing slug, and the restaurant id in the slug position is still a miss, since
the role widens who may ask and not what the URL is. `restaurantsFor` is the matching list for the
chooser and the switcher: the whole table for an admin, `membershipsFor` for everyone else, in one
shape so nothing downstream knows which it got.

### What it costs

An admin on the dashboard is indistinguishable from the owner to every page there, including the
logo upload and the staff-password rotation — both things the admin could already do from
`/admin`, through the same helpers. The switcher and the `/dashboard` chooser list every
restaurant — which is why the switcher is a searchable combobox rather than a row of pills, and
the chooser grows a search box past six entries. `landingPath` still sends admins to
`/admin` after sign-in; the dashboard is reached from a restaurant's admin page, and the header's
menu entry, and carries an "Admin" tab back.

### The campaigns copy went too

`/admin/restaurants/[id]/campaigns` — the list, the composer and the automation pages — was the one
owner-facing screen the admin area duplicated, and it was built in July 2026, before this decision,
when an admin genuinely could not reach the owner surface. Once they could, the copy answered a
question nobody asks: the same three components, the same `listPageData`, the same actions, at a
second URL. Six route files, differing from the owner's in a `basePath` string and a padding `div`.

They are deleted, and the "Manage campaigns" card on a restaurant's admin page went with them — the
Dashboard card one row above already opens the surface that has it, and two buttons to the same
screen is what a leftover looks like from the outside. The factories in `broadcast-routes.ts` and
`automation-routes.ts` stay exactly as they are: the `resolve` seam is not indirection now that it
has one caller, because a POST runs no parent load, so it is the whole authorization standing in
front of every action — and it is the seam the specs drive those actions through rather than the
page. `restaurantFromParams` lost `pausedAt` and `googleReviewUrl` with the last caller that read
them.

The cost is one URL an admin might have bookmarked, and a header: on the owner surface the
restaurant is named by `dashboard/[slug]/+layout.svelte`'s band, where the admin copy carried a
back-link. The band is the better answer — it also says whether the restaurant is sending.

### What would change the answer

A page on the owner surface that an admin must _not_ be able to use — none exists, and the
functional spec lists nothing of the kind. Or an admin who should see some restaurants and not
others, which is a different role and would want rows after all.

For the campaigns copy specifically: an admin-only control that belongs _on_ the campaigns page and
must not be shown to an owner. That is a reason for admin-only markup inside the one page, not a
reason for a second copy of it — the copy is the thing this entry exists to avoid.

## 39. The test suite shares one module registry per worker, and no spec touches the mock registry

The vitest `server` project runs on the `threads` pool with `isolate: false`. Every module mock
the suite uses — the PGlite database swap, `$env/dynamic/private`, the two providers,
`$app/server` — is registered exactly once, in `src/tests/support/setup.ts` and
`server-mocks.ts`, with the mock instances held behind `globalThis` symbols. Specs vary the
environment through `setEnv` and program the provider singletons through `emailSpy`/`smsSpy`;
none registers a mock of its own. The three specs that call `vi.resetModules()` run in a second
`isolated` project under default per-file isolation, listed in `src/tests/isolated.ts`.

### What forces this

Per-file isolation made the suite spend three times as long re-importing the server module graph
as running tests — 2m42s of a ~4-minute CI redeploy, on every push. Sharing the registry cut the
suite from 42s to ~17s locally and the CI test step to 60s. But a shared registry keeps every
evaluated module, with whatever imports it captured, alive across all the files a worker runs —
which is precisely what per-file mocks silently assume is not happening. Each file's
`vi.mock` factory minted fresh spies, so a flow module cached during an earlier file recorded
its sends on an instance the current file never read; a file that mocked fewer modules than its
neighbours left _real_ providers in the cache, and one shuffled-order run dialed the actual
Twilio API from inside the suite. The runtime can also re-run a registered factory after
invalidating its cache mid-suite, which is why the instances are `globalThis` singletons rather
than factory-scoped — same reasoning as the PGlite handle.

### What this is not

License to trust the default file order. The leaks above pass a plain `npm test` and appear only
under orderings CI never produces; the proving incident failed 63 tests across five innocent
files on one shuffle seed and passed the next. Reproduce suspected order-dependence with
`npm test -- --sequence.shuffle.files`, and do not "fix" such a failure by reverting
`isolate: false` — that trades the diagnosis for a 2.4x slowdown. The rules are enforced, not
remembered: `meta.spec.ts` fails any spec that calls a mock-registry API
(`vi.mock`/`doMock`/`unmock`/`doUnmock`) outside the isolated list, any re-mock of a
suite-shared module anywhere, and any stale entry in `ISOLATED_SPECS`.

## 40. An offer is a tracked ordering link, and the click replaced redemption

**Decided:** August 2026, before launch. This is the pivot several earlier entries carry a
superseded note for: §§10, 20, 28, 29, 32 and 34 fell entirely, and §§4, 11, 12, 21, 22, 25 and
30 in part.

Every guest still gets a unique `offer` row at signup, on their birthday, or from a broadcast
drop — but what it _means_ changed. Messages no longer carry a redeemable code and a hosted
offer page; they carry `{origin}/go/{token}`, which 302s to the restaurant's own online-ordering
site (`restaurant.orderingUrl`, a new required onboarding field, owner-editable in Settings) and
stamps `offer.clickedAt` on the way through, first-click-wins. Campaigns can attach an optional
literal **promo code** (A–Z/0–9/dash, 2–16, uppercased, snapshotted onto each offer like the
description); the message says "use code X at checkout" and the restaurant's POS is what honors
it. Removed outright: offer expiry, offer codes and the code prefix, `/offer/{token}`, staff
redemption at `/redeem`, guest self-redemption, the staff role and its shared password (Better
Auth's `emailAndPassword` is off; `/login` is one emailed-code form), check amounts, recorded
and estimated revenue and the average check, and the admin's redemption corrections. The
`/review/{token}` SMS redirect (§24) survives unchanged.

### What forced it

Both launch clients already run online ordering through their POS. For guests who order at a
screen rather than a counter, the redemption ceremony was pure theater — and it was also the
system's weakest link: it asked staff to participate in our bookkeeping mid-service, and where
they couldn't, the fallback was self-redemption, whose safeguard was openly social rather than
technical (§32). Every downstream feature — the review request, the dashboard, the pitch — stood
on a measurement that depended on strangers performing a ritual correctly. A click on a link we
minted is the signal the system can actually observe on its own: weaker as proof of a sale, far
stronger as a fact.

### The `/go` design

The same shape as §24's `/review`, for the same reasons: the offer token is already minted,
already unguessable, and already the guest's, so the route reuses it rather than minting a
second credential; the redirect is a **302** because `orderingUrl` is editable and a cached 301
would outlive an edit; and the fixed ~61-character length is what the SMS septet budget is
assembled against. The destination is only ever the stored column — nothing from the request —
so the redirect cannot be steered.

The stamp is `set clicked_at = now() where clicked_at is null`, and it never blocks the
redirect: the guest is on their way to place an order, and our bookkeeping losing a race is not
their problem. `HEAD` requests and `Sec-Purpose`/`Purpose: prefetch` requests skip the stamp —
mail clients and browsers fetch links nobody tapped. A security scanner that issues a plain
`GET` is indistinguishable from a guest and **counts**. That is accepted pre-launch rather than
engineered away, and its distortions are known and named: a false click suppresses that guest's
reminder, triggers a review request for an order that never happened, and inflates the
click-through rate. The alternatives — an interstitial "tap to continue" page, JS-fired
beacons — cost every real guest a step to filter a minority of scanners, and at launch scale a
human reading the offers list can spot a click storm. Revisit on the first observed distortion
that misleads an owner.

A paused restaurant still redirects — pausing suppresses sends, not links already in inboxes. An
unknown token, or a restaurant whose `orderingUrl` was never set, answers 404: there is nowhere
to send that person. The missing field is **flagged, not gated** — it leads the admin setup
checklist as "every offer link answers 404 without it", but signup keeps working, because a
restaurant mid-provisioning taking signups is better than a dead form.

### Offers never die

Expiry existed to bound a _liability_: a redeemable code is a promise of free food, and the
counter needed to know when to stop honoring it. A link to the restaurant's own ordering site
promises nothing the restaurant doesn't control at its POS, so the whole expiry apparatus —
the "valid for" window, end-of-local-day arithmetic on offers, broadcast end dates, offer
retirement on cancel (§20) — came out rather than being carried as dead weight. Two structural
consequences:

- **`offer_customer_active_uq` kept its name and lost its predicate.** It is now a full unique
  index on `(customer_id, coalesce(run_id, campaign_id))`: one offer per guest per send,
  forever. The partial form existed so a redeemed offer freed its slot; with nothing ever
  leaving the index, re-dropping an offer to the same audience means starting a **new run**,
  which is the honest shape anyway — each send keeps its own numbers (§11's rule, reached from
  the other side).
- **Broadcast drops stopped skipping offer holders.** The old exclusion skipped guests holding
  a live offer; with offers immortal, "holding one" is a state no guest ever leaves, so the
  exclusion would have shrunk every audience monotonically toward zero. The run's message claim
  is the dedup, and the daily broadcast limit is the spam bound. Cancelling a broadcast now
  just stops its sends — there are no undelivered codes to retire, only links that were never
  sent.

### The sequence re-anchored on the click

The reminder still fires four to seven days after issue, now to guests whose link is
**unclicked** (welcome and birthday campaigns only — §30's scoping is untouched). The review
request moved from the redemption (§29) to **one to three days after the first click**, welcome
campaigns only, still requiring `googleReviewUrl`. The click is the closest signal there is to
"they ordered", and the day's delay puts the ask after the food rather than while the cart is
open. With no redemption event there is no inline send anywhere any more: the hourly job is the
only sender of both stages, `claimMessage` still arbitrates, a failed row still blocks the stage
and lands on the admin retry worklist, and §29's inline-vs-backstop machinery reduces to the one
scheduled path.

### What it costs

A click is not an order. The old system, honestly worked, measured food handed over; this one
measures intent a step earlier, and the restaurant's POS — not us — sees the sale. That is why
revenue reporting left the product entirely rather than surviving as a model: with no check
amounts and no redemption there is nothing measured to anchor an estimate to, and a purely
modeled dollar figure under a "results" heading is a promise the dashboard cannot keep. The
dashboards report signups, clicks, click-through rate and reviews, and the pitch's ROI slider is
labeled as a sales model. Add to that the scanner distortion above, and the soft spot both
share: the numbers are honest about engagement, silent about food.

### What would change the answer

A client whose guests genuinely order at the counter, not online — they would need something
redemption-shaped again, and it should be rebuilt from this ledger rather than by reviving the
old pages. _(That client arrived: §50 is the rebuild. The click stays the whole story for
online-only restaurants, and "offers never die" stands — a redemption marks an offer used without
freeing its slot.)_ Resend-side click tracking becoming per-message (not domain-level, §5 of the spec)
would let email clicks corroborate `/go` clicks. And if scanner GETs ever visibly distort an
owner's numbers, the fix on file is a lightweight bot filter at `/go` (user-agent and timing
heuristics) before any interstitial is considered.

## 41. The printable QR PDF is designed outside the app

**Decided:** August 2026.

The admin QR page (`/admin/restaurants/[id]/qr`) turns the signup code into a half-Letter
(5.5 × 8.5 in) table card — but the app does not generate the PDF. No PDF or raster library runs
on workerd (the constraint that already shaped `qr-png.ts`, §33), and a layout engine is a much
bigger dependency than a PNG encoder. So the app's contribution is a _prompt_: `qrPdfPrompt` in
`src/lib/server/qr-pdf.ts` bakes the restaurant's name, its postal address when one is stored
(the email-footer field), its exact signup URL and the welcome offer text into short instructions
an admin hands to whatever AI agent they use, together with the QR SVG downloaded from the same
page — vector into a print PDF, and the prompt itself demands the quiet zone that `qrSvg`, unlike
`qrPng`, does not carry (§33: the SVG leans on the white backing its caller gives it). The
finished PDF comes back as an upload.

The prompt is deliberately short and says nothing about colour. An earlier version prescribed the
email `PALETTE`'s nine hexes and a fixed content hierarchy, and the cards came back tasteful and
bland; the rewrite pins only the deliverable, the QR rules and what the card must say, and sets
the mood with a single image — a window poster from a local print shop. Do not "improve" it by
adding the palette back.

A restaurant with no welcome campaign gets **no prompt at all**, only an explanation: the signup
route answers that state with a 500 (`requireWelcome` — broken data, not a case to handle), and a
printed card must never advertise a gift that is neither configured nor claimable. The QR
downloads and the upload slot stay available, since the code's URL is permanent either way.

The upload lands in the `UPLOADS` bucket under a random flat `qr-pdf-*.pdf` key, with the
logo-save discipline (store-new → point-row → delete-old) and validation by the `%PDF-` magic
bytes rather than the client-supplied MIME type. Two serving facts a future reader might
otherwise "fix":

- The download endpoints (`/admin/restaurants/[id]/qr/pdf` and `/dashboard/[slug]/qr/pdf`) are
  `no-store`, unlike `/logos/[key]`'s immutable year. The addresses differ in kind: a logo URL
  names an object whose key is never reused, these name the _restaurant_, whose PDF gets replaced.
  Caching them would serve the old card after a replace. The owner's adds `private`, since it sits
  behind a membership check and is never a shared cache's to keep.
- Like every object in the bucket, the PDF is also incidentally fetchable at `/logos/<key>`.
  Accepted rather than engineered around: the key is an unguessable UUID, the same exposure class
  as the logos themselves, and the content is a thing designed to be printed and left on tables.

The admin QR _downloads_ moved to `/admin/restaurants/[id]/qr/download` when the page took the
`qr/` URL — a clicked download link sends `accept: text/html`, which a sibling `+server.ts`
loses to the page in content negotiation. The owner's routes never had that problem:
`/dashboard/[slug]/qr` is itself an endpoint, so `qr/pdf` beside it competes with no page.

**The finished card is the owner's to download** (`/dashboard/[slug]/qr/pdf`), added August 2026.
It is designed _for_ a restaurant, and an owner reprinting one after a spill was previously
emailing us for a file already stored under their name. Only the download crosses the line:
designing, uploading and replacing stay admin work, because the design step happens outside the
app entirely — an upload slot on the owner's dashboard would promise a step they cannot take, and
would let them replace a card nobody had then designed. So the results page shows a download when
a card exists and an explanation when it does not, and never an upload. A restaurant with no card
is an ordinary state, not an error: the endpoint 404s, which is reachable only by typing the URL,
since the page renders no link in that state.

---

## 42. A preview reads uploads through to production's bucket

**Decided:** August 2026.

A preview deployment binds its own R2 bucket, `customersfly-uploads-preview`, so nothing a pull
request does can touch a real restaurant's logo or printable card. That much was right from the
start. What was missed is that the preview's _database_ is a Neon **branch of production**
(`.github/workflows/deploy-preview.yml`), so it arrives holding production's rows — including
every `restaurant.logo_key` and `restaurant.qr_pdf_key`. Those columns name objects that exist
only in production's bucket. Neon gave us copy-on-write branching for free; R2 has no equivalent,
and the two halves of the same clone came apart: every preview showed broken logos, and every card
download 404'd.

**A preview binds production's bucket a second time, as `UPLOADS_FALLBACK`, and reads fall through
to it on a miss.** `getUpload` in `src/lib/server/uploads.ts` is the whole mechanism and the only
module that names the binding: it tries `UPLOADS`, and consults the fallback only when that misses.
The binding is declared under `env.preview` alone, so production and local dev bind nothing there
and the optional chain makes the entire thing inert — there is no fallback to disable, because
outside a preview it does not exist.

### Why not sync the buckets

The obvious fix is a CI step copying production's objects into the preview bucket — `rclone` or
`aws s3 sync` against R2's S3 endpoint, incremental, and one shared preview bucket means a single
sync serves every open PR. It was rejected on four counts, and the fourth is the one that settles
it:

- **It is a snapshot.** A logo uploaded to production after the sync is missing again until
  something re-runs it. The read-through is never stale by construction.
- **It needs an R2 access key pair in GitHub secrets** — a durable credential with write access to
  production's bucket, held by CI, so that previews can _read_.
- **It costs time and storage on every PR**, for objects nothing may look at.
- **It puts strictly _more_ production data at rest in the preview bucket, not less.** The
  read-through copies nothing: production's objects stay in production's bucket and are streamed
  through on demand. A sync duplicates them into a second bucket where they then sit, including
  for restaurants no PR was ever going to open.

### Isolation is structural, and the part that is only a convention

Every write already took an explicit bucket: `putLogo`/`deleteLogo` (`logos.ts`) and
`putQrPdf`/`deleteQrPdf` (`qr-pdf.ts`) are handed `platform.env.UPLOADS` by every caller. Adding a
read-only path required changing no write path at all, which is why this is a small change rather
than an audit.

The consequence worth writing down, because it looks like a bug the first time it is read: on a
preview, _replacing_ a logo stores the new object under a fresh key in the preview's own bucket,
points the row at it, and then deletes the old key — which, being production's, is not in the
preview's bucket, so the delete is a no-op miss. Production's object survives untouched and the
preview serves its own. That is the correct outcome, and it falls out of the arrangement rather
than being special-cased.

**Cloudflare has no read-only R2 binding.** Nothing at the platform level stops that handle being
written to, so "read-only" here is a property of where the name is allowed to appear, enforced by
two guards in `src/tests/meta.spec.ts`: `UPLOADS_FALLBACK` may be named in `src/app.d.ts` and
`src/lib/server/uploads.ts` and nowhere else, and `wrangler.jsonc` must bind `UPLOADS` to the
_preview_ bucket under `env.preview`. The second is the one that matters most — the expensive
mistake is not a missing fallback, which is merely broken images again, but a swapped or renamed
entry that makes a preview **write into production**.

### What it costs

Production logo and PDF objects become reachable through the preview Worker. For logos this
changes nothing real: they are already served publicly from production at the same paths, and the
preview database is a full clone of live customer data, against which the images are the least
sensitive thing present. The PDFs are worth naming separately — they sit behind admin and
membership checks, so on a preview an owner sees production's card when the preview holds none.
That is the intended behaviour, since it is the same file for the same restaurant, but it is
production bytes behind a preview URL rather than a re-serving of something already public.

A miss now costs two R2 round trips instead of one. Only on previews, only for keys neither bucket
holds, and a preview's own object never reaches the fallback at all.

A miss in **both** buckets still 404s. The read-through fixes a preview's empty bucket; it
deliberately does not turn a genuinely missing object into a monogram or a blank, because that
would hide a real storage fault in production behind a preview convenience. `/{slug}/logo` keeps
serving its transparent pixel for the one case that is not a fault — a restaurant with no logo at
all (§37).

### What would change the answer

Previews ceasing to branch production — seeding a preview database from a fixture instead — would
remove the mismatch entirely and with it the reason for any of this. Cloudflare shipping a genuine
read-only R2 binding would turn the convention into a guarantee and retire the first guard. And if
the bucket ever grew large or held anything a preview should not read, the answer would flip
towards seeding rather than towards syncing, for the reasons above.

## 43. The admin console looks unlike the owner dashboard, and names every door by whose it is

The admin list gives each restaurant a card with three labelled destinations — **Manage**,
**Owner view**, **Guest signup** — and the `/admin` header band is deliberately not the colour of
the `/dashboard/{slug}` one: same shape, same rail, a shield instead of the restaurant's logo, no
amber wash, and an inverted pill under the current tab.

### What forces this

An admin holds three views of the same restaurant and moves between them constantly: the admin
page that configures it, the owner dashboard that reports on it (§38 — the same URL the owner
uses, not a copy), and the public signup page a guest reaches from a table QR code. The list
linked two of the three and labelled neither: the restaurant's name went to the admin page, and a
grey `/{slug}/vip` under it went to the guest page. The owner dashboard was reachable only by
opening the restaurant first and finding a card there.

So the two mistakes were both structural rather than careless. Reaching the owner's view took a
detour through a page that looks nothing like it, and once on either dashboard nothing on screen
said which one it was — the two were the same warm band over the same tiles, and the surest tell
was noticing which URL had loaded.

### Why the cards, and why the labels read as people

A table row cannot hold three destinations. Cells are for facts of the same kind, and "the three
screens this restaurant has" is not a fact — it is a set of doors, each needing an icon, a name
and a sentence saying where it goes. The card gives them a strip of their own along its bottom
edge, which is also the only place on the page where the three appear together and can therefore
be told apart.

They are labelled **by whose screen each one is**, not by what it contains, because that is the
distinction being got wrong. "Dashboard" and "Signup" name features and leave an admin to remember
which audience each belongs to; "Owner view" and "Guest signup" answer it in the label. The two
that leave `/admin` open in a new tab and carry the arrow glyph — an admin checking what a guest
sees is mid-task on the list, not finished with it.

### Why the console is a different colour rather than a different shape

The structural half of the fix would be undone by making the two surfaces look alike again, and
the obvious "improvement" for anybody tidying up is to give the admin band the same warm wash the
owner's has. It must keep the _shape_ — one product, one rail, learned once — and must not keep
the palette. The wash, the amber pill and the restaurant's own logo mean "this is the restaurant's
view of itself"; a shield, an untinted band and an inverted pill mean "this is ours". Nothing else
on either page carries that information at a glance.

### What it costs

Cards are taller than rows, so fewer restaurants fit on a screen — which is why the list grows a
name-and-slug filter past six of them, and why volume moved up onto the title line rather than
sitting in a column of its own. Three destinations rendered per restaurant is three anchors per
card, none of which a keyboard user can skip past; they are in a single labelled strip at the end
of each card for that reason, rather than scattered through it.

### What would change the answer

A restaurant count large enough that even filtered cards do not scan — a few hundred — would want
a density toggle or a table view back, with the destination strip surviving as a row menu. And if
the admin area ever grew a surface an owner also has, the colour split stops being a two-way tell
and needs saying in words instead.

## 44. A restaurant has its own band inside the console, and its overview holds no doors

Everything under `/admin/restaurants/[id]/` renders beneath a shared band: the restaurant's mark,
name, slug and sending state; a switcher and the two links that leave `/admin`; and a rail of the
five pages the restaurant has. The overview page below it carries settings, setup, sending and
access — and no navigation cards at all.

### What forces this

The console had two levels of navigation and drew one. `/admin`'s own rail says which _section of
the console_ you are in, which is Restaurants or Demo leads. But a restaurant has five pages of its
own, and those were reachable only as a column of cards halfway down the overview: "Dashboard",
"Signup QR code" and "Records", each a heading over a lone outline button, interleaved with
"Setup", "Campaign" and "Access", which are headings over a real decision. Nothing stood out
because the two kinds wore one shape — a door and a switch drawn identically, sorted by neither.

Below that page it got worse rather than better. Each sub-page opened with a grey back arrow and
the restaurant's name, doing the work of navigation and identity at once and neither visibly: no
way to reach a sibling page without going up and back down, no way to reach the owner's view of the
same restaurant at all, and nothing on screen naming the restaurant except a link out of it.

### Why a band rather than a wider card grid

The three facts that belong to a restaurant on every one of its pages are _which_ restaurant, where
else it can be opened, and which of its pages you are on. Those are exactly the contents of a
header band, and the app already has one that does this job at the same altitude —
`dashboard/[slug]/+layout.svelte`. Building a second one differently would have been a second
answer to a question already answered.

So it is deliberately the same shape: mark, title, segmented rail, a searchable switcher that lands
on the _same section_ of the restaurant switched to. It is deliberately **not** the same palette —
§43 is about the console and the owner dashboard being told apart at a glance, and a band nested
inside the console is still the console. No amber wash, an inverted pill under the current tab.

Once the rail exists, the overview's three navigation cards are a second copy of it, and deleting
them is what lets the remaining panels be read as what they are. The record counts stay, as
counts and as links: "432 guests, 293 of 552 links clicked, 0 failed" is how an admin tells a
restaurant that is working from one that is merely configured, and none of it was on the page
before. A number is a reason to open a list; a heading is not.

### What it costs

Three loads now run for one restaurant page — the layout's, the page's, and the sub-page's own
`restaurantFromParams`. The duplication is deliberate: the CSV export endpoints under these routes
run no layout load at all, and their specs construct request events by hand, so a sub-page that
read its restaurant from `parent()` would work only where a parent happened to have run. Two
indexed lookups on a primary key is the cheaper mistake.

The layout also returns `restaurant`, which each sub-page's own load shadows. Nothing reads the
wrong one — a layout component sees only layout data — but it is a name meaning two slightly
different shapes in one route tree, and worth knowing before adding a third.

### What would change the answer

A restaurant growing a sixth and seventh page would overflow the rail on a phone; it already
scrolls, but past about five tabs a rail stops being scannable and wants grouping. And if the
console ever gains a page that spans restaurants rather than belonging to one, it does not go in
this band — it goes in the console's own rail beside Restaurants and Demo leads.

## 45. The birthday automation ships on, on both channels, with a real offer

**Decided:** August 2026, reversing the shape it was built in.

A birthday campaign was created as a **draft on email alone**, carrying a suggested offer of our
own wording, waiting on the owner's Campaigns page. It is now created **active on `'both'`**, and
it opens on **the welcome offer's own text**. `ensureCampaign` still never writes `status` on an
existing row, and the switch and the wording are still the owner's.

### What forced it

The draft was defended on the guest's behalf: a birthday text is a second unprompted message on a
channel the guest has heard from once, at signup, so the owner should choose it rather than inherit
it. That reasoning is sound about the _message_ and wrong about the _product_. This automation
fires on a day nobody at the restaurant is watching for — that is its entire value, and it is the
one thing a restaurant cannot do by remembering to. Shipped off, it is a feature the client bought
running at zero until someone happens to open a page they have no reason to open.

The consent argument also does not distinguish it from the welcome text, which ships on: the same
checkbox on the same signup form takes SMS consent for both (§23), and a birthday wish is the
message that most wants the channel a guest actually reads.

The offer text moved for the same reason the state did, and then moved again. A default that is
only a _suggestion_ can be anything; a default that is **actually sending** has to work in a
kitchen it was never shown. The first attempt was a sentence of ours —
`Get 20% off your order! (up to $10 off)` — and it failed on the channel it now ships on: the
birthday text spends its septets on the brand line, the greeting, the link and the STOP notice, and
what is left clamps a description that long. For any restaurant whose name runs past about thirteen
characters the guest received `Get 20% off your order! (up`, and with a promo code as little as
`Get 20% off` — a dangling parenthetical, and an **uncapped** discount where the cap was the point.

So the campaign carries **no wording of its own**. Provisioning hands it the welcome offer's text,
which is better on all three counts: an admin typed it for _this_ restaurant, it is a live offer
they are already honouring, and it has been through the same one-segment budget on the welcome
text, so it fits. The promo code is deliberately not copied — a code minted for the welcome offer
is not one this campaign may spend.

### What it costs

A restaurant now starts sending a message its owner never composed — though not one nobody wrote:
it is the welcome offer, on a day that offer was not written for, which is a smaller surprise than
a sentence from us and still a surprise. Three things bound it: the send reaches only guests who
gave a birthday, on the day (`ownMessageAudience` prices exactly this pool), the pause switch and
the campaign's own switch both still stop it, and the wording is one edit away on a page the
Campaigns list links. The SMS budget guard in `birthdays.ts` is unchanged, and `runBirthdays` still
skips demo restaurants.

The reminder stage did **not** move with it. `reminderChannels` still defaults to email (§30): a
reminder arrives on nothing the guest did, days later, and remains the owner's call.

### What would change the answer

Existing restaurants were left alone deliberately — this is a default, not a migration, and there
is no way to tell a campaign nobody has opened from one an owner deliberately left off. A
hand-written `UPDATE` in the shape of 0019 is the tool if that is ever wanted, and it should be run
knowing it starts texts for restaurants that did not ask.

**That is also why the admin edit page's self-heal passes `statusOnCreate: 'draft'`.** It fills in
the missing row for a restaurant provisioned before the feature existed, and it runs on any save of
that page — a corrected phone number. Left to the new default it would have been the migration this
entry says it is not making, triggered by whichever admin happened to open the page: the row it
creates is for an owner who has never been shown the automation. Provisioning is the path that
means "set up under today's defaults"; a gap being filled is not.

And if a restaurant is ever provisioned by an admin who leaves the welcome offer generic, the
birthday message inherits it — which is the case to give this campaign a field of its own on the
create form, not to give it back a sentence of ours.

## 46. The `/dashboard` chooser draws each restaurant, and says where a figure is not counted

`/dashboard` is the fork an account with more than one restaurant lands on — one restaurant still
redirects straight through, and an admin always stops here because they are an owner of every
restaurant on that surface (§38). It used to be a name, a slug and a **See results** button per
restaurant. It now carries the owner dashboard's own header band and gives each restaurant a card:
its `brand-mark`, a pause or demo badge, a seven-day signup sparkline with the week stated beside
it, when the last guest arrived, and its all-time VIPs and link clicks. The card _is_ the link.

### What forces this

A chooser has one job, and a list of names does not do it. An admin looking at every restaurant
CustomersFly has cannot tell from a column of names which one is worth opening; an owner with three
recognises them by their sign, not by their slug. Both are choosing, and neither was given anything
to choose on.

The data was already there and already shaped: `restaurantActivity` in `setup-state.ts` returns
signups, clicks, last-signup age and a zero-filled local-day series for every restaurant in three
grouped scans, bucketed through the same `localDay` the dashboards use. The chooser reuses it and
the console's own `sparkline.svelte`, so a restaurant's week reads the same on both pages.

It is fetched **after** the two redirects rather than beside the list. Both redirects are the common
case, and parallelising would charge every owner of one restaurant a whole-table summary on their
way past a page they never see.

### Why one door per card, and no checklist

The obvious next step is the admin console's card — the three labelled destinations (§43) and the
setup chips. Both stay out. This is the _owner_ surface: every card opens `/dashboard/{slug}`, so
the band is the warm one and not the console's grave one, even when an admin is reading it, and an
"Admin view" chip says why the list is that long. What is still missing from a restaurant's
provisioning is work an admin does _to_ it, and it has a page. Adding either here makes a second
console at a URL owners also reach, and the chooser stops being a fork.

### Why the demo shows an em dash rather than a zero

The demo restaurant's dashboard is generated — `DEMO_BASELINE` plus `demoHistory()` — because the
demo purge would eat backdated rows. So it genuinely holds no guests, and every honest count of them
is zero while the dashboard the card opens shows months of history. A card reading **0 VIPs** and
**No signups yet** under a **Demo** badge is a confident falsehood about the one restaurant on the
list that has no guests by design. It gets `—` and a sentence saying the figures are generated.

### What it costs

`restaurantsFor` no longer runs its own query: `restaurantChoicesFor` holds the fork — the one
answer to "which restaurants does this account reach" — and `restaurantsFor` narrows its rows to
id, name and slug for the layout's switcher. Three columns are fetched that the switcher discards.
That is the price of not having two copies of the admin rule, and the narrowing is what keeps them
off the wire on every navigation inside a dashboard.

The filter and the sort appear together past six restaurants, the same threshold the console's
filter uses, and for the same reason: below a screenful they are two controls in front of a list
that can already be read whole.

### What would change the answer

A few hundred restaurants would want paging, and the card would have to shrink toward the console's
denser row. And if the chooser is ever wanted as an admin's landing page rather than an owner's, it
is the band that has to change first — the colour is what says which surface an account is on, and
a warm band over console controls is the exact confusion §43 removed.

## 47. The operator's manual is a page in the console, not another file in docs/

**Decided:** August 2026.

`/admin/handbook` is a rail tab beside Restaurants and Demo leads, holding four sections — how the
product works, how to onboard a restaurant, what the owner sees afterwards, and what running it day
to day involves. It has no load, and it links no restaurant.

### What forces this

CustomersFly is a managed service. There is no self-serve signup, so every restaurant is put on the
system by hand, and the procedure for doing it is genuinely long: eleven fields on a three-step
form, four of which fail silently when left empty, a slug that cannot be changed once saved, an
invite that refuses an admin's own address, and a birthday campaign that ships already sending on
text carrying the welcome offer's wording. `docs/provisioning.md` records all of it and is walked
end to end before it is trusted.

The reader who needs it is not the reader it addresses. `provisioning.md` is written for somebody
with the repository open — an engineer, mid-change, cross-referencing this file. The person doing an
onboarding is signed into `/admin` in a browser, often with a restaurant owner on the phone, and the
repository is not a surface they have at that moment. Between those two people sits every fact that
is cheap to get wrong and expensive to undo.

The two obvious answers are both worse. Pointing the admin at GitHub asks them to leave the task to
read about the task, on a surface that will show them a hundred files they must not touch. Trimming
the runbook until it fits in tooltips scatters one procedure across nine pages and loses the order,
which is most of what a procedure is.

So the manual became a page, on the surface it describes, able to link the controls it names.

### What it costs

**Two documents now describe one procedure**, and nothing enforces that a sentence in
`onboarding.svelte` still matches `provisioning.md`. The suite cannot check prose. What stands in
its place is a paragraph in AGENTS.md making the handbook part of the same-commit rule `docs/`
already carries, a `sections.spec.ts` that catches the structural half of the drift — a rail row
scrolling nowhere, a link to a route that has been renamed — and a reviewed date on the page that
moves only when a section has been walked again rather than merely edited. The division of labour
is deliberate: the runbook stays the longer wherever both describe a step, and the handbook links
the console instead of restating the detail, so there is less overlapping text to keep in step than
the two page counts suggest.

Two smaller calls inside it look like oversights and are not.

**The page has no load.** It would be natural to give it one — every other page under `/admin` has
one, and a list of restaurants would make the paths on it clickable. But nothing on the page comes
from a row, and the page most likely to be opened while something is broken is the worst one to make
depend on the database. When the Neon compute quota ran out (§35), every DB-backed page returned 500
for a day; a manual that goes down with the thing it explains is a manual that is never there when
it is wanted.

**It links no restaurant.** Paths needing an id are written as paths in `<code>` rather than as
anchors. A sample id is a link that is wrong for every restaurant but one and dead the moment that
one is removed, and it is exactly the sort of link a reader trusts because everything around it is a
real link.

Out of scope here: the single page with a rail down the side, and the tab in the console's own rail.
Neither is a new call — §44 already names both, closing with the rule that a console page spanning
restaurants goes beside Restaurants and Demo leads rather than inside a restaurant's band.

### What would change the answer

**A second operator who is not also an engineer.** Today the two documents have one author holding
both in their head, which is what makes discipline a sufficient mechanism. With somebody onboarding
restaurants who never opens the repository, the drift stops being tolerable and the runbook should
become the page's _source_ — generated or extracted — rather than its sibling.

**The handbook outgrowing one scroll.** At that point it is a hub of sub-pages rather than a page
with a rail, and §44's reasoning about a second level of navigation applies to it directly.

## 48. The pitch deck is one light artefact, and reached from the console's rail

`/pitch` is not a page a reader visits; it is an instrument a salesperson holds up. That difference
decided two things a page would have answered the other way.

**The deck does not follow the viewer's theme, and does not contain one either.** It carries `light`
on its container, which re-declares the light palette inside whatever tree it finds itself in — the
same reasoning as `table-card.svelte` and `signup-preview.svelte`, which pin the guest cream because
printed card stock does not repaint itself when the reader flips the site to dark. The wrapper
covers the fixed controls as well as the slides, because they sit outside the scroll container and
were otherwise the one part of the deck still wearing the app's theme.

The rejected alternative was a second copy of the palette under a `.light` block. `:root, .light`
was taken instead: two copies of a palette are two palettes, and the second goes stale in the first
theme change nobody remembers to mirror.

**The rhythm is a half-step, not a dark band.** The redesign first alternated cream slides against
four slides forced onto the espresso band, on the reasoning that two neighbours sharing a tone read
as one long slide across a table. Shown end to end that was wrong in a way a single slide could not
reveal: twelve slides flipped the room between light and dark six times, and a presenter scrolling
it is doing that to somebody's eyes in a restaurant. The contrast that survives is `WARM` in
`deck.ts` — one shade off the background — plus the amber demo block, which is a colour field rather
than a mode. `deck.spec.ts` fails on a slide that forces `dark`, so the band cannot come back by
accident.

Some of the espresso work paid for itself anyway: the slides built for a dark band are the ones
carrying the biggest type and the least chrome, and they kept both.

**The console reaches the deck from the rail, as a door out.** Nothing in the app linked to `/pitch`
before, so an admin had to remember the URL. It sits before Handbook — reference material stays
last (§44) — opens in a new tab, wears the outward arrow the restaurant pages' doors wear (§43),
and is never the current tab, because an admin reading the deck is not on an admin surface at all.

The rejected alternative was a page under `/admin` that framed or re-listed the deck. It would be a
second copy of the thing to keep in step, and it would put the console's chrome around a surface
whose whole point is that it has none.

### What would change the answer

**A prospect profile shipping again.** `PROSPECTS` is empty today, so the rail's link needs no
argument. With profiles in the file the console link becomes a _chooser_ — which prospect is this
deck for — and that is a page under `/admin` after all, with the deck still opening in a new tab
from it.

**A deck built to be read rather than presented.** The pinning is right for something held up in a
room. A deck someone opens alone, on their own screen, at night, has the opposite argument, and the
`light` wrapper is one class to remove.

---

## 49. The sign-in page is an artefact beside a form, and the code is drawn as a docket

`/login` was a centred card on the app's own chrome: header above, footer below, a `Card.Root`
holding an email field, and the same card holding six OTP slots on the second step. It worked, and
it was the one page in the product that said nothing about the product. An owner arriving from the
marketing site — a page built out of printed card stock, ticket paper and a hand-drawn amber rule —
landed on a form that could have belonged to anything.

**The page is chrome-free, and the left half is a pinned artefact.** `/login` joins `/pitch`,
`/[slug]/vip` and `/demo/ordering` in `BARE_ROUTES`. Two things forced it. Half-page artwork has
nowhere to go under a fixed header that reserves `pt-17` and floats a pill over the top of it; and
the header's nav is a scroll-spy over the landing sections, which is not what someone holding a
six-digit code needs offered to them. The page owes what it took away, so it carries the wordmark
(linking home, the way back out) and the two legal links itself.

`sign-in-art.svelte` is pinned to an espresso night in **both** themes, the same call
`table-card.svelte` and `signup-preview.svelte` make and the reason `.light` exists for the deck
(§48): a picture that repaints itself because the reader flipped the site to dark is no longer the
picture. Only the panel is fixed — the form beside it is fully themed, so a dark-mode owner still
gets a dark form, and an amber hairline separates the two in either mode, since neither `--border`
nor a literal grey reads against a cream page _and_ an espresso one.

**The artwork is the product's own paper, not a stock photograph.** Three dockets on a spike, one
per beat of the loop — scan, send, click — because a restaurant already has that object on the
counter and because the loop is what the owner is signing in to look at. Every figure on them is the
same fictional restaurant the landing page uses, and, as everywhere else in the product, none of
them claims revenue. The dockets are `aria-hidden` decoration and the spike is what goes below `lg`:
a stack of paper squeezed above a form on a phone is a stack nobody can read, so the panel becomes a
short band carrying the wordmark and the display line alone.

**The code entry is a ticket, and that is the argument for the whole page.** The second step draws
its six slots on a docket — an uppercase header, a dashed tear with a notch punched at each end,
Fraunces numerals in the cells — because the sign-in code _is_ the same kind of object the guest
receives, and saying so is the one thing this page can say that no other page can. The caption
beside it says it in words: six digits, the same way your guests get theirs.

**The clock beside the code is the server's number, not a written-out ten.** `OTP_EXPIRY_SECONDS` is
exported from `auth.ts` and carried over by the login `load`, because three surfaces state that
lifetime — the plugin that enforces it, the email that promises it, and now the page that counts it
down — and a countdown that outlives the code it is counting is worse than no countdown. The
countdown and the thirty-second pause on _Send a new code_ are both cosmetic: the server's expiry
and its three rate limits are what actually hold. They earn their place by telling the reader
whether to keep waiting or start again, which the old "Send a new code" did not.

Two smaller behaviours came out of watching the step fail. `sentAt` is page state rather than
anything derived from `form`, because a mistyped code re-renders the same step and must not restart
a clock the server never restarted; and a rejected code is cleared from the slots, because leaving
it there means the next keystroke lands on a full field.

**None of this touched the server.** The account-existence answer is unchanged — an unknown address
still reaches the code step having sent nothing — and the one message for every way a code can be
wrong is still the one message. A redesign that made the page more helpful about _which_ address
has an account would have undone the reason the copy is worded the way it is.

### What would change the answer

**A second way in.** The page is built around one field and one code. An SSO or passkey button
changes the form's shape enough that the docket, which is sized to the six slots, would need
re-proportioning around it.

**Sign-in on a phone becoming the normal case.** The spike is the desktop half of the idea, and
below `lg` the page currently keeps only the band. If most owners sign in from the floor, the
dockets deserve a horizontal arrangement rather than being dropped.

## 50. In-store redemption is rebuilt from the ledger, and the guest performs it

**Decided:** September 2026, pre-launch.

**Decision:** a restaurant is provisioned with a **redemption mode** — `online`, `in-store` or
`both` (`restaurant.redemption`, default `online`) — and the tracked link `/go/{token}` follows
it. For an online-only restaurant it is exactly the redirect §40 built: stamp the click, 302 to
the ordering site, no page. For a restaurant with an in-store door it renders a hosted offer page
with a button per mode: **Order online** is a POST that stamps `clicked_at` and redirects;
**Redeem in store** asks the guest to confirm in front of staff, stamps a new `offer.redeemed_at`
exactly once, and shows a screen for staff — the gift, the promo code, and a ten-minute countdown.
Both stamps are engagement signals: the reminder stops on either, the review request follows the
earlier of the two, and the dashboard draws a tile and a chart per door the restaurant has. Two
things tighten "one welcome offer per person" alongside it: a guest is unique per restaurant by
**phone** as well as by email, and a real restaurant's signup screen no longer hands over the
offer token.

### What forces this

§40 named the case in advance: "a client whose guests genuinely order at the counter, not online —
they would need something redemption-shaped again, and it should be rebuilt from this ledger rather
than by reviving the old pages." That client arrived. The two launch restaurants order online; the
next ones take orders at a counter, and for them a link that 302s to an ordering site sends the
guest nowhere they can use the gift.

The old pages were not revived, and the reasons are the ones §40 gave for removing them. The
staff login (a shared credential typed off a card), the staff redeem page, the offer codes and
their prefix, the check amounts and the revenue estimate were each a thing that asked staff to
take part in our bookkeeping mid-service. What comes back is the one piece §32 built at the end
of that era and which needs no staff at all: the guest marks the gift redeemed themselves, in
front of the person serving them. The write is `redeemOffer` in `redeem-offer.ts` — a conditional
UPDATE, `where redeemed_at is null`, which is the whole of "one-time use" and the only atomic path
neon-http allows. Nothing else happens in it; the review request is the hourly job's, below.

### The doors are POSTs, and online-only restaurants skip the page

A GET that stamped a click would count every mail scanner, link prefetcher and SvelteKit hover
preload as a guest. The old redirect accepted that distortion (§40) because it had no page to hide
behind; the hosted page does, so its doors are form POSTs — something only a person makes. The
"Order online" form is a **plain** form, deliberately without `use:enhance`: its action answers
with a redirect off this origin, which `applyAction` would hand to `goto()`, and `goto()` refuses
to leave the site. Someone will add `enhance` for a spinner; the comment on the form says why not.

An online-only restaurant's link stays the bare redirect rather than a page with one button. The
launch clients' links are in guests' inboxes now, and a step added to every one of them for a
feature none of their guests can use is a cost with no buyer. The load branches on the mode before
it returns anything, and the old GET spec's cases run unchanged against that branch.

### The safeguard is social, and the screen only means "recent"

Nothing technical can prove staff watched the tap. What the page can do is make the claim it
shows staff a claim only a live phone can make: after the tap the stub becomes one large
countdown, ticking from ten minutes, and it settles to a stamped "Redeemed on {date}" when the
window closes — on exit as well as entry, so a tab left open past the window does not keep showing
the privileged screen. A screenshot shows a frozen number; the live page counts.

Ten minutes rather than §32's two: that panel confirmed a scan-and-tap at the counter, this screen
is shown _at_ the counter by someone who may have tapped at the table, and a window that lapses
while they walk up teaches guests to tap at the last second and staff to distrust the screen.

The server sends an **age**, never an instant. `redeemedAgoMs` is how old the redemption was when
the response was produced; the client anchors it to its own clock (`redeem-window.ts`,
`LiveAnchor`) and every tick is device-time arithmetic from there. A phone minutes off the server
therefore still counts down from the true age instead of opening stale or freezing at ten. The
action's response carries the same age, and the page sets its anchor from the response _before_
awaiting the load re-fetch, so the staff screen appears the moment the tap lands rather than a
round trip later. A reload at the counter keeps the countdown, since the load hands back the age
again; an old redemption's age is past the window and can never bring the screen back.

### The slot is never freed

`offer_customer_active_uq` stays a full unique index. §11 built it with a `WHERE redeemed_at is
null` predicate so a redeemed offer freed its slot; §40 removed the predicate when nothing could
spend an offer any more. Redemption does not put it back. A redeemed gift is a spent gift, not a
vacated one: the guest has had this send's offer, and a second welcome offer minted into the freed
slot would be exactly the double welcome the index exists to prevent. A campaign that wants to
re-drop to the same audience still needs a new _run_.

### The review request anchors on the earlier signal

`least(clicked_at, redeemed_at)` — `engagedAt()` in `sending.ts`, and the expression
`offer_engaged_idx` is built on. It is immutable once either stamp exists, so a guest who clicks on
day one and redeems in store on day five has one review window, opened by the click, and the
redemption never re-opens it. (`claimMessage`'s unique on `(offer_id, kind, channel)` would refuse
a second row regardless, §29; the anchor is what keeps the select from even offering one.) The
reminder's predicate is the mirror: neither stamp. Both live in `sending.ts` in row form
(`offerBlocksSend`) and SQL form (`unengaged`, `engaged`, `engagedAt`), so the hourly job, the
age-out count, the campaigns page's audience sentences and the admin retry cannot disagree about
what "engaged" means. `offer_unclicked_issued_idx` keeps its old predicate and is now a superset of
the reminder's — a redeemed-but-unclicked row stays in it, unread. Cheap while redemptions are a
minority of offers; tighten it in a later migration if the reminder scan slows.

### The mode is set by us, not the owner

The ordering site is owner-editable; the mode is not. Changing it changes what every link already
in guests' inboxes does — a redirect becomes a page, or a page loses a door — and which tiles the
dashboard draws, so it is a provisioning decision made once with the restaurant, and the owner's
Settings page states it and says to ask us. The handbook's "exactly three things" stays true. If
owners turn out to switch doors seasonally, that is the reason to reverse this; the field would
join the ordering site on Settings and the handbook, this entry and the settings spec change
together.

### One welcome offer per person, tightened twice

**The phone.** `customer_restaurant_email_uq` alone let anyone rejoin on a fresh address with the
number they already gave, and the welcome text landing on that phone is the one thing that proves
the number is theirs. So `customer_restaurant_phone_uq` — one guest per number per restaurant — and
the signup flow looks a guest up by email and then by phone. A phone match with a new address is an
existing guest in every respect but one: nothing about them is updated, since the submitter proved
ownership of neither the address on the row nor the number, and the welcome goes to the address
**on file**, never the one typed. The screen says "already a VIP", as it does for a re-submitted
address, and reveals neither which detail matched nor the address it mailed — the same
non-oracle standard §19 and the login page hold to. Two rows matching different guests — the typed
address on one, the typed number on another — can only exist from rows written before the number
was unique; the address wins, since that is the inbox the submitter can read.

**Except on the demo.** Its one list is shared by every prospect who ever tried it, so a number
matching there is as likely a colleague's second run — or the same prospect with a second address —
as a returning guest, and merging them would mail the _first_ prospect's inbox, hand the second no
offer cookie, and dead-end the walkthrough at its first beat (the first review of this change
caught exactly that). Nothing on that list is a real guest, so a returning number starts over: the
earlier run's row is deleted before the insert (its offer cascades; the purge would have taken it
within the week regardless) and the unique index then admits the new one.

**The rate follows the mode, not the sum.** `usedFor` in `$lib/redemption` picks the numerator a
restaurant's rate is over — clicks, redemptions, or either-door use — and both the dashboard tile
and `automationTotals` go through it. A restaurant switched between modes keeps the stamps from its
old door, and a rate over `used` on a counter restaurant would have counted its old online clicks
as redemptions under a "redeemed in store" caption — the second thing that review caught.

`customer.phone` now stores the parsed **E.164** at insert, amending §31's note that it kept the
raw text: two spellings of one number must be one row to the index, and SQL cannot normalise the
rows written before this. Those stay raw and match only by exact string — bounded, and the
pre-flight in `docs/provisioning.md` finds any duplicates the unique index would refuse before the
migration is deployed.

**The token.** §32 called it "an accepted hole — for now": a new signup saw its offer token on
screen, so anyone could invent details on a public signup page and immediately act on the offer.
With an in-store door that act is a redemption, and the fix §32 named is taken — one step further
than it wrote. The token is withheld from every real restaurant's signup response, not only when
a channel delivered: the message is the only hand-over, and a guest who controls neither the inbox
nor the phone it went to has no offer. The demo keeps the on-screen link, because its walkthrough
hands the link over directly and a prospect's own signup is the only guest it has.

### What it costs

An in-store redemption is a tap, not a sale, exactly as a click was; the honesty boundary §40 drew
around revenue is unmoved. The redemption is only as good as the copy that asks for it in front of
staff, and a guest who taps it alone at home has spent a gift nobody honoured — the page says so
before the tap and cannot stop it. The five-tile dashboard for a `both` restaurant is one tile past
a tidy grid. And an existing restaurant's guest whose number was stored in a different spelling
before 0031 can still rejoin under that spelling; the index sees two strings.

### What would change the answer

Owners switching modes themselves (above). A POS that can validate the promo code at the counter,
which would make a redemption a fact the till records rather than a tap the guest performs. And
guests redeeming at home and arriving to a spent gift often enough that the confirmation dialog
is not doing its job — the fix on file is a second tap ("staff have seen it") rather than a staff
login, which §40 will not have back.

## 51. An offer's online destination belongs to the offer, not the restaurant

**Decided:** September 2026, pre-launch.

**Decision:** `offer_template.ordering_url`, optional, snapshotted onto `offer.ordering_url` at
issue; the online door lands on `coalesce(offer.ordering_url, restaurant.ordering_url)`. Owners set
it per offer beside the description and promo code — in the offer library, on each automation's
page, and so on every one-time campaign that attaches the offer. The restaurant's URL stays on
Settings and the admin form as the fallback, and the docs now say to put the generic ordering page
there.

### What forces this

§40 gave a restaurant one ordering URL and every offer the same redirect, on the assumption that
the promo code did the work at checkout. Some ordering sites do better: an item's own page, or a
link that applies the discount on arrival. An admin who set one of those as the restaurant's URL —
for the welcome offer, the only offer at provisioning time — sent every later birthday offer and
one-time campaign to the welcome item as well, with a code in the message that did not match the
page. The destination varies by offer; storing it per restaurant was a modelling error the launch
clients were already at risk of.

### Why snapshot, and why the fallback stays live

The description and the promo code are snapshotted so a template edit never changes what a guest
was promised; the link follows them, so an inbox link keeps landing where it did when it was sent.
The restaurant's URL is deliberately _not_ snapshotted and never was: §40 made `/go` a 302 rather
than a 301 precisely so an edited ordering page takes effect on links already sent. The two rules
meet at `coalesce`: an offer with its own link is pinned, one without follows the restaurant.

### What it costs

One more optional field on three forms, and a fourth thing the SMS cannot carry — the text still
sends the fixed-length `/go` link, which is the point of it. The welcome offer's link is edited on
the welcome automation's page rather than the admin form: the admin form treats the welcome text as
restaurant fields, and a fourth one there would drift from the three other places offers are
edited.

### What would change the answer

A POS whose deep links carry the guest's own code, which would make the link per _offer instance_
rather than per template — that would need a URL template with the code interpolated at issue.

## 52. A welcome offers several gifts on one offer, and the guest picks one

**Decided:** September 2026, pre-launch.

**Decision:** the welcome campaign owns an **ordered set** of offer templates, up to five active,
and a guest's welcome offer carries one `offer_item` per active one — an option, with its own
snapshot of the description, promo code and link. The guest **picks one**: the first door they tap
on any gift writes `offer.chosen_item_id` in the same conditional UPDATE that stamps `clicked_at`
or `redeemed_at`, and from then on a door on any other gift is refused and every surface shows the
pick alone. The `offer` row stays the guest's single grant: one token, one `/go/{token}` link in
one message, one reminder, one review request, one slot.

Automations own their templates through `offer_template.campaign_id` (with `position` and
`retired_at`); `campaign.template_id` becomes a broadcast's alone, enforced by a CHECK. The owner
adds, reorders and retires offers on the automation's own page. Retire, never delete. Only the
welcome sends a set: a birthday present is one present and a one-time campaign attaches one offer.

### What forces this

The ask was one welcome link offering a choice of several gifts, each with both doors. The obvious
shape — several `offer` rows per guest — is refused by the database and by half the system built on
top of it:

- **`offer_customer_active_uq`** is a full unique index on `(customer_id, coalesce(run_id,
campaign_id))`. A welcome offer has no run, so its bucket is the one permanent welcome campaign
  row: one welcome offer per guest, forever, deliberately (§40). Three offers would need a run per
  gift, a second campaign per gift, or the index gone — and the index is what stops a double
  welcome.
- **Every counter reads the offer row.** The dashboard's tiles and history, the campaign totals, the
  admin offer list and its export, the customer list, the setup gaps. Three rows per guest would
  have tripled `issued` overnight and divided every rate by three.
- **The follow-ups are per offer.** The reminder selects unengaged offers inside a window and the
  review request selects engaged ones; `message_scheduled_send_uq` keys on the offer. Three rows
  would have sent three reminders four days later and asked for three reviews.
- **One message carries one link.** The SMS templates are assembled against `/go/{token}`'s fixed
  length, and a text has no room for three links or three codes.

An item is none of those things. It is the part that genuinely varies per gift — what it says, what
code it carries and where it lands — and the pick is one column on the offer, so nothing above had
to be widened.

### Why one pick, not every gift

The first build of this (PR #109, closed unmerged) handed the guest every gift, each usable once,
with its own stamps rolled up to the offer. The product call was a pick instead: the promise is one
welcome gift per guest, and a set of three handed over whole is three gifts. The pick also removed
most of what that build cost:

- **No roll-up.** Nothing is stamped on an item. The pick is written by the statement that stamps
  the offer, so `chosen_item_id` is non-null exactly when the offer is engaged, and every counter,
  `unengaged()`, `engagedAt()`, `offerBlocksSend`, `countAgedOut` and the claims read what they
  read before sets existed.
- **Per-offer figures that add up.** A picked offer counts once, against its pick, so the By offer
  table's Picked column sums to the campaign's used figure. Offered — the items made from a
  template — is the one column that counts options rather than guests.

### How the pick holds

- **One conditional UPDATE per door**: `chosen_item_id is null or chosen_item_id = $item`, plus
  `redeemed_at is null` on the in-store door, plus an `exists` proving the item belongs to the
  offer. neon-http has no transactions; the condition is the whole rule, and two phones tapping
  different gifts produce one pick and one refusal. The refusal's reason is read only on the refusal
  path, so `redeemOffer` is still one write.
- **A single-gift offer is not picked at issue.** `chosenOf` reads its only gift as the answer.
  Leaving the column null keeps "picked" and "engaged" one fact for every offer, and a guest whose
  one-gift offer gains a second option before they use it still gets to choose.
- **Top-up stops at the pick.** A newly added welcome offer reaches a returning guest's offer only
  while it is unpicked, and the condition is inside the INSERT, so a pick landing between the read
  and the write still wins. A guest who has picked is re-sent their pick alone.
- **NO ACTION on the foreign key**, not RESTRICT or SET NULL. An item goes only with its offer, by
  cascade, and NO ACTION is checked at the end of that statement, when the offer is already gone;
  deleting a picked item on its own is a fault and fails. The referencing column carries a partial
  index (`offer_chosen_item_idx`) so the demo purge and the seed wipe do not scan `offer` per item
  deleted.
- **An online-only link redirects only where there is one answer** — one gift, or a pick. With a
  choice still open it renders the page with online doors: a redirect to the first gift would make
  the pick for the guest behind a hop they never see, and a link scanner's GET would make it for
  them.

### What it costs

Three snapshot columns left `offer` for `offer_item`, so every reader of them moved, and every
surface that renders offer text has to show the pick alone once there is one: the page, the signup
re-send, the retry worklist, the reminder, the demo's two message surfaces. They all go through
`giftsToShow`. Most can only ever see an unpicked offer — a reminder is due only while unengaged —
and route through it anyway, so none depends on remembering why.

**The copy says "or".** `joinOffers` joins with "or" by default, and the welcome email, the
reminder and the signup page ask the guest to pick one. A line reading "a free starter and a free
dessert" promises both.

The welcome's **text message says how many gifts there are, and drops the promo codes**, when the
offer carries more than one ("Pick one of 3 gifts"). One GSM-7 segment cannot hold two codes, and a
joined list of descriptions does not survive the templates' clamp either: three ordinary
descriptions came out as "A free tiramisù on your next visit, A complimentary." in the first
preview. A count cannot be cut mid-word, and the page behind the link carries each gift beside its
own code.

**Retiring the last active offer has to be refused, and cannot be refused perfectly.** An automation
with no active offer reads as absent, which turns its signup page into a 500 — so the count lives
inside the retire's own UPDATE rather than in a check before it, which narrows the window from two
page loads to two statements overlapping. It does not close it: neon-http has no transactions and
the two statements touch different rows, so READ COMMITTED will not serialise them. The residual
state is recoverable rather than terminal — the offer-set actions resolve their campaign by its row
so Restore still works, and every admin settings save restores the first offer of the set (`healEmptyAutomation`, §54). `ensureCampaign` still un-retires the seed offer at provisioning, which is a second reason
that template's id is derived rather than random.

`ensureCampaign` had to flip to campaign-first, since an automation's templates now point at their
campaign. The race it used to handle by ordering is handled by deriving the seed template's id from
the campaign's instead. `ensureSeedTemplate` extends that to position `n`, which is how the demo
ships two welcome offers idempotently and how a rewording reaches it on deploy.

Two migrations: `0033` moves each offer's text into one item and hands templates to their
automations, and `0034` adds the pick and backfills it on every engaged offer from its only item,
with a guard that no engaged offer is left unpicked.

### What would change the answer

A guest who should take **more than one** gift, or gifts with separate lifecycles — one that
expires while its siblings do not, or one that can be revoked. Those are properties of a grant, and
an item is not a grant: it has no token, no message and no slot of its own. That shape wants item
stamps back, or several offers.

### Choosing before using (September 2026)

The first page drew every door on every ticket, so a guest with three gifts met six equal buttons,
and the first "Order online" they brushed wrote the pick and left the site with no way back. The only
warning was one muted sentence above the stack.

The offer page now separates the two. While there is a choice each ticket offers **Choose this gift**
and nothing else, with its promo code hidden; choosing one opens that ticket's doors, shows its code
and a line saying that using it makes it the pick, and folds every other gift into a row that can be
chosen instead. The selection is client state — it moves freely and is never sent — and a refusal
selects the gift it names, so the message is drawn where the guest can see it.

Nothing on the server moved. The pick is still written by the first door tapped, in the same one
conditional UPDATE that stamps the offer, so everything under "How the pick holds" stands as written.
A guest who chooses and never taps a door has picked nothing.

## 53. A partner code is a source on the guest, not a campaign of its own

**Decided:** September 2026, pre-launch.

**Decision:** a restaurant has any number of **partner codes** — `partner` rows with a name and an
immutable key — and each is the restaurant's one signup URL with `?via={key}` on the end. A guest
who joins through one is credited on `customer.partner_id`, written once, when the guest row is
inserted. Nothing else about that guest differs: the same page, the same welcome offers, the same
messages. Partners live on the admin **QR & print** tab, each with its own QR downloads and an
uploaded window card. Owners see the live ones read-only on Campaigns, their results page gains a
**Signups by source** table, and the admin customer list and its CSV gain a **Joined via** column.

### What was tried first

PR #110 (closed unmerged) made a partner sign a `campaign` of type `partner` at `/{slug}/vip/{key}`
with an offer of its own. Every sign then issued its own welcome offer, so "one welcome offer per
guest" stopped being a database invariant — `offer_customer_active_uq` keys on the campaign — and
had to be re-held in the signup flow. Three campaign-typed queries had to be widened, and one of them
turned out to be what hid a sign's template from the offer library. The product call was narrower: a
partner is where the code hangs, not what it gives.

### Why a query parameter on the same route

- **A printed code must never 404.** An unknown, mistyped or retired key is still the signup page,
  and the guest still joins. A path segment needs a route of its own, where a key that names nothing
  has to become a 404 or a redirect.
- **No new route and no reserved word.** `?via=` is a query value, so `partnerKeyProblem` shares the
  slug's shape rules without its reserved list; a partner called `admin` shadows nothing.
- **The key is resolved twice.** The load hands the page only a key that names one of this
  restaurant's partners, and the action resolves the posted key again. The hidden field is never
  trusted as an id.

### Why the credit is written once

A guest already on the list who scans a partner's code was not brought by that partner, so the
re-submit paths never touch `partner_id`. Writing it once also makes every figure a plain grouping:
`sourceCounts` and `signupSources` in `src/lib/server/partners.ts` group the customer table,
left-joined to each guest's single welcome offer for "used".

### Why a retired key still credits

Retiring means the partnership ended. A scan still arriving means the card is still in the window,
and the owner would rather see those guests against the partner than read them as table-card
signups. A retired partner stays on the admin list, marked, and appears in Signups by source while
it has signups in the range; it leaves the owner's Campaigns cards.

### Why on QR & print, and why a table

§44 names five tabs as the restaurant rail's limit, and everything a partner is to an admin is print
work: a key that cannot change once printed, a code, a card. So the tab keeps the restaurant's own
card and code first and lists the codes below them, each with a page at `qr/partners/[key]` that the
rail keeps lit. The four-step card recipe moved into `card-recipe.svelte`, because a second copy of a
page that is mostly instructions is a second set of instructions to keep in step. The prompt changes
two lines for a partner — a window card, read from the pavement — and nothing else (§41).

Signups by source is a table rather than a chart. The chart ramp is one hue (§16), and a series per
partner would need colours nobody has validated. It is bucketed by local signup day over the history
window, so the range control scopes it with no query, and "used" is keyed by the day the guest
joined: of the guests who came from here in this range, how many have used their gift.

### What it costs

- A `partner` table and a nullable, partially indexed `customer.partner_id` (migration 0035, which
  nothing on existing rows can fail).
- Owners cannot create or rename a code. Keys are printed and cards are designed by us (§41), so a
  new partnership is a request to us.
- A source is only as good as the code scanned. A guest who types the bare URL, or scans the table
  card after seeing the window card, is direct.

### What would change the answer

A partner that should hand out an offer of **its own** — a different gift, or a code the till can
tell apart. That is a campaign rather than a source, and it is what #110 built.

## 54. Provisioning facts are the admin's; what guests are shown is the owner's

**Decided:** September 2026, pre-launch.

**Decision:** once a restaurant exists, the admin settings page (`/admin/restaurants/[id]`) edits
the **provisioning facts** alone — name, timezone, postal address, Google place id, Google review
link, redemption mode — plus owner access and pausing. The four things the owner also edits are the
owner's alone: the **welcome offers** (Campaigns), the **ordering site**, the **reply-to address**
and the **logo** (Settings). An admin changes those where the owner does, through Owner view (§38).
The create form is the one exception: it still collects all of them, one welcome offer included,
because a restaurant has to be born with them.

### What forces this

Each of those four had two editors, one on each side. Two forms per column meant two validators,
hand-copied and already disagreeing on their error strings; three names for the reply-to address
("Contact email", "Reply-to address", and the setup check's own); and an admin box labelled "First
welcome offer" that edited one of up to five while the owner's page edited the set. §38 already put
admins on the owner surface for campaigns, and the reasoning there holds for a field as much as for
a page: a second copy is a second thing to keep right.

What the owner cannot edit stays with us for the reasons it always did. The mode changes what every
link already in an inbox does (§50). The review link and the address are Places facts the owner has
no reason to touch, and the address is a legal one. The slug is printed.

### How it holds

- `parseRestaurantSettings` reads six fields and returns exactly the columns the save writes. It
  never reads the owner's fields, so a crafted post cannot reach them.
- `restaurant-fields.svelte` takes `mode: 'settings'` and renders the reduced groups
  (`SETTINGS_SECTIONS`), with two doors out to the owner's Campaigns and Settings in place of the
  fields that moved.
- A setup gap the owner now owns — no ordering site, no reply-to address — links to the owner's
  Settings in a new tab, labelled as leaving the console. The admin page still says what is missing.
- **Switching the mode to one with an online door is refused while the restaurant has no ordering
  site.** The admin can no longer type one on this page, and saving `online` without it would make
  every link a 404. A save that leaves the mode alone is never refused for this, so an admin can
  still fix a name on a restaurant already missing its ordering site.

### What it costs

- An admin fixing a typo in a welcome offer opens Owner view rather than the page they are on.
- The settings page no longer previews the signup page; it edits nothing the preview draws. The
  create form keeps its preview.
- The birthday self-heal on save reads the stored welcome text instead of the form's.

### What would change the answer

A field an admin must be able to change on a restaurant whose owner view they cannot open — which,
while admins reach every owner dashboard through the same guard, does not exist.

## 55. No ambient decoration: the brand is its paper objects

**Decided:** September 2026, pre-launch, after a full design audit of every route.

**Decision:** the product carries **no ambient decoration** — no blurred colour pools, no dot-grid
overlays, no pinging status dots, no marquee, no floating cards and no hover lifts — on any surface:
marketing, the pitch deck, the demo, the guest pages, the owner dashboard or the console. What stays
is what is drawn from the restaurant's own world: the table card, the dockets, the gift ticket, the
message and dashboard mocks, the `grain` paper texture, and the one underline that draws itself on.

### What forced it

The landing page's "warm ambient" look — two soft amber pools and a masked dot grid — was copied
onto about eleven surfaces, including the owner band (whose comment said so: "the landing page's warm
wash, at a quarter of the volume") and the console, whose band kept the dot grid and called it the
whole of the distinction from the owner's (§43). The audit read every one of those as the most
recognisable template signature on the page, and none of them carried information. They also fought
the one idea that is the brand's own: paper. A cream card on a lit, blurred, dotted backdrop is a
card floating in a stock hero; the same card on flat stock is a piece of print.

The motion said things that were not true. A pinging "Live" dot implies an event arriving now; "Live"
is a setting, and the schedule is hourly. A marquee of feature nouns restated the section beneath it.
Dockets bobbing on a spike are not what paper on a spike does.

### How it holds

- The float and marquee keyframes and their `--animate-*` tokens are gone from `layout.css`, so a
  class naming them does nothing rather than quietly bringing a loop back.
- A status chip is a static dot. Where something genuinely is in flight — a broadcast mid-send — the
  copy says so.
- The console band keeps §43's distinction by palette alone: no amber tint, a shield, an inverted pill.
- Nothing fades in on scroll outside the pitch deck. The `reveal` action was on nearly every landing
  block, the contact page, the demo and the owner's Results, so a reader skimming down met blank
  bands that filled in behind them; on a dashboard it held numbers back for an entrance. The deck
  keeps it, because a slide arriving is what a presentation does.
- A status chip does not say "Live" over figures that are not: the demo restaurant's owner band
  says "Demo · sample figures", and its Results are the generated ones `/demo/dashboard` draws.
- The guest paper is not repainted by `dark:` utilities. Pinning its tokens (§56) left Tailwind's
  `dark:bg-input/30` and friends active on a dark-mode phone, so the inputs sat in grey wells on
  cream. The `dark` variant in `layout.css` excludes `.guest-page` and `html.guest-paper`, the
  latter for the dialog portalled outside the wrapper.

### What it costs

The first screen of the landing page is quieter, and the owner band has less "warmth" to carry an
owner across from the marketing site. The warmth is meant to come from the objects and the type.

### What would change the answer

A decoration that is itself one of the objects — lamplight falling on the table card, drawn once,
motivated by the thing it lights — is a different claim from a colour pool behind a heading, and
would be argued on its own merits rather than restored by habit.

## 56. A restaurant's guest pages are printed in its own ink, chosen from a measured list

**Decided:** September 2026, pre-launch.

**Decision:** `restaurant.accent` holds a key into `GUEST_ACCENTS` (`$lib/guest-accent`), eight
inks the owner picks between on Settings. The guest paper — signup, the offer page and the
email-preference pages — sets `--primary-ink`, the monogram's fill, and the button fill, its text
and the focus ring from it. The first version stopped at the text, and a re-audit found every
restaurant's buttons still CustomersFly amber; each ink now carries a measured `fill`/`onFill`
pair, and the house amber keeps today's light fill with dark text. The paper itself,
the layout, the emails and everything on the owner and admin surfaces are unchanged. Null is the
house amber, and choosing amber stores null.

### What forced it

The guest pages are promised to the owner as "your own VIP club", and for every restaurant
without a logo they were the same page with a different initial: CustomersFly amber on CustomersFly
cream. A guest at Bella Vista and a guest at Trattoria Sole met one brand, and it was ours.

### Why a list and not a colour picker

`--primary-ink` on the guest paper sets small text — the restaurant's name over a ticket, the
countdown's caption — and a freely chosen colour cannot be promised to read there. Every ink in the
list holds at least 4.9:1 on the cream; `guest-accent.spec.ts` computes it rather than trusting the
values, so an ink added by eye fails the suite instead of shipping an unreadable ticket. A key is
stored rather than a colour so a later change to an ink's exact value repaints every restaurant
that chose it.

### What it costs

A fourth owner setting, and the handbook's "exactly three values" became four. Emails keep the
house amber: the mail shell is hand-copied hex (`PALETTE`), and per-restaurant inks there would be
a second rendering of this list.

### What would change the answer

A restaurant whose brand colour none of the eight approximates. The answer then is a ninth measured
ink added to the list, not a free field.

## 57. The logo keeps the shape it was uploaded in

**Decided:** September 2026, pre-launch.

**Decision:** `brand-mark.svelte` fits an uploaded logo into a box in its own proportions, never
cropped: both dimensions `auto` under a `max-height` and a `max-width`, the email masthead's own
rule. The logo is mounted on a small ticket stub (card stock, a notch punched in each side by a
radial mask, a dashed rule inset) that follows its shape. The monogram keeps its ringed circle.
Every caller names a `size`, which maps to a box and a stub width for a logo and a diameter for the
monogram; size is never a class passed through `class`. The settings page's email preview passes
`framed={false}`, because the email cannot draw the stub.

### What forced it

Every page drew the logo as `rounded-full object-cover` in a square box. Arlington Cafe uploaded a
406×120 wordmark over a photo, and its signup page showed the middle third of the word in a circle.
The owner's Settings page promised the opposite beside the upload field ("a square mark or a wide
wordmark both work… never cropped"), which was true of the email masthead (§37) and false of every
page, including the preview panel next to the sentence.

### Why a ticket stub

The bare file looked unfinished on the page: a photo banner pasted onto cream with nothing around
it. The stub is the gift ticket's tear line drawn small, so the frame is one of the product's paper
objects (§55) rather than a ring in our colour. It is masked rather than drawn with circles in the
page colour, as the ticket's notches are, because the mark sits on cream, on cards and on espresso;
a drop-shadow on a wrapper traces the masked edge, since a mask clips its own element's shadow.

### Why not a capsule, or the circle for square files

A pill with padding and the old ring clips the ends of a photo banner into a stadium and shrinks a
square logo to fit the inset; the stub's straight sides frame both shapes without cutting either. Keeping the
circle for square logos needs the file's dimensions, which are not recorded: reading them at upload
means a migration and a header parser per format with no raster library on workerd. That stays the
upgrade §37 already names, and it would make Outlook's size exact too.

### What it costs

A square logo is a rounded square rather than a ringed circle, so a logo and a monogram no longer
share a silhouette in lists. The mark's width now varies by restaurant, so a wide wordmark takes
up to three times its height beside a name. In the header band on a phone that cost the
restaurant its name, so the band caps a logo at twice its height below `sm`, and anything wider is
drawn shorter rather than truncating the name. The stub adds a few pixels on every side.
