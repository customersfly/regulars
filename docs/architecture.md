# Architecture

How regulars is put together: where each concern lives, the signatures other modules call, and
the rules that keep the map true. Every module and signature named here exists; a change that
makes one wrong updates this page in the same change.

## Runtime

- **SvelteKit 3** on **Cloudflare Workers** (`@sveltejs/adapter-cloudflare`), files in **R2**.
- **Postgres** through `pg` (node-postgres) and **Drizzle ORM 1.0**, core query builder and `sql`
  templates only (no relational queries). Production may bind **Hyperdrive**.
- **Better Auth** for sessions; sign-in is an emailed six-digit code, no public sign-up.
- **Resend** (SDK) for email, **Twilio** (plain `fetch` to a Messaging Service) for SMS.
- **valibot** for every schema: env variables, remote functions, forms.

`npm run dev` needs no accounts: with no `DATABASE_URL` it runs on a PGlite file under `.data/`,
migrated on every start and seeded on the first, and prints every email and text (sign-in codes
included) to the terminal instead of sending it (see "The console transport" below).

## Request lifecycle

1. `src/hooks.server.ts`
   - `init` (dev only, no `DATABASE_URL`): opens the PGlite file through `openDevDatabase()` and
     hands it to `useDatabase()`. Guarded by `import.meta.env.DEV`, which Vite replaces before
     chunking, so a build contains no PGlite at all.
   - `handle`: `/api/auth/*` goes to `authHandler` (get-session and sign-out only, 404 for the
     rest); every other request gets `locals.user` from the session cookie (a request without
     the cookie never touches the database). Each response passes through `closeAfter`, which
     ends the request's Postgres client once the body has streamed, and leaves with the security
     headers, redirects included: `nosniff`, `X-Frame-Options: DENY`, a referrer policy
     (`no-referrer` on `(guest)` routes, whose URLs carry tokens; `strict-origin-when-cross-origin`
     elsewhere) and HSTS outside dev.
   - The content security policy is Kit's `csp` option in `vite.config.ts`: `default-src 'self'`,
     scripts from this origin or carrying the response's nonce, inline styles allowed (style
     attributes, the guest ink's `<style>`, email previews' `srcdoc`), images `self data: blob:`,
     no objects, no framing. mode-watcher's pre-paint theme script would carry no nonce, so the
     `(site)` layout's `ModeWatcher` sets `disableHeadScriptInjection` and `handle` writes the
     script into app.html's nonced tag (`%regulars.theme%`, empty on guest routes). A new inline
     script or third-party origin needs the policy changed.
2. Every load, endpoint and remote function calls a guard from `guards.ts` itself. The hook
   authorizes nothing.
3. `src/routes/+layout.server.ts` returns `{ user: { id, email, name, role } | null }` to every
   page.

## Modules

### Configuration

| File                          | Owns                                                                                                                                                                                                 |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/env.ts`                  | Every environment variable (`defineEnvVars`), all optional, read as `''` when unset. Code imports them from `$app/env/private`. A new variable is added here and in `.env.example`.                  |
| `src/lib/brand.ts`            | The operator's identity: `brand.name`, `tagline`, `contactEmail`, `postalAddress`, `town`, `repoUrl`. Only the share image (`static/social-preview.svg`, `.png`) repeats the name and tagline.       |
| `src/cloudflare-workers.d.ts` | Types for `cloudflare:workers`: `env.UPLOADS`, optional `env.HYPERDRIVE`, optional `env.SENDS` (the campaign-batch queue).                                                                           |
| `cloudflare.config.ts`        | The Worker: R2 `UPLOADS`, the `SENDS` queue producer, optional Hyperdrive. No cron triggers (they live in `workers/jobs/`). A pull request's preview (`isPreview`) gets its own bucket and no queue. |

Bindings are read from `cloudflare:workers` in one module each: `UPLOADS` in `uploads.ts`,
`HYPERDRIVE` in `db/index.ts`, `SENDS` in `queue.ts`.

### Database: `src/lib/server/db/`

```ts
// index.ts
type Db = PgAsyncDatabase<PgQueryResultHKT>; // one type for pg and PGlite
type Tx = PgAsyncTransaction<PgQueryResultHKT>;
function db(): Db; // the current request's database, connecting on first use
function useDatabase(database: Db | undefined): void; // dev PGlite and tests only
function closeAfter(locals: App.Locals, response: Response): Response; // the hook's
```

- One `pg.Client` per request, keyed by `event.locals`, opened lazily and closed through
  `waitUntil` after the body is sent. A Worker cannot reuse a socket across requests. Real
  `db().transaction(async (tx) => ...)` is available: use it whenever two writes belong together.
- A connection that cannot be made is logged once (`db: could not connect: <code>`), and every
  query of that request, transactions included, rejects with its error as the `cause`. `pg` alone
  would leave them pending.
- Raw results differ by driver. Read raw SQL with `db().execute<Row>(sql\`...\`, 'objects')`,
  which returns `Row[]` on both.
- `HYPERDRIVE.connectionString` wins over `DATABASE_URL`. Neither set (outside dev): the first
  `db()` throws "No database configured".

| File             | Owns                                                                                                                                                                                                                                                                               |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schema.ts`      | Every table, its locks (unique indexes) and CHECKs, the value unions (`CampaignType`, `CampaignStatus`, `Channels`, `Channel`, `RunStatus`, `MessageKind`, `MessageStatus`) and row types (`Restaurant`, `Customer`, `Campaign`, `Offer`, `Message`). Re-exports `auth.schema.ts`. |
| `auth.schema.ts` | Better Auth's tables (`user` with `role`, `session`, `account`, `verification`). Generated by `npm run auth:schema`; never edit by hand.                                                                                                                                           |
| `dev.ts`         | `openDevDatabase()`: opens `.data/pglite`, migrates, seeds once. Used by the hook's `init` under `npm run dev` and by `scripts/seed.ts`.                                                                                                                                           |
| `seed.ts`        | `seed(db: Db): Promise<boolean>`: the development data, written only into a database with no users. `scripts/seed.ts` runs it in plain Node.                                                                                                                                       |
| `drizzle/`       | One baseline migration. `npm run db:generate` adds the next; CI fails on drift.                                                                                                                                                                                                    |

**The locks.** A unique index is how two concurrent writers agree: a claim is an insert that
loses to the first. Read an index's comment in `schema.ts` before changing it.

| Table               | Lock                                                                                      | Meaning                                                                                                                                    |
| ------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `restaurant`        | `restaurant_slug_uq`                                                                      | Slugs are printed on QR codes.                                                                                                             |
| `restaurant_member` | `restaurant_member_user_restaurant_uq`                                                    | One membership per owner and restaurant.                                                                                                   |
| `partner`           | `partner_restaurant_key_uq`                                                               | One `?via=` key per restaurant.                                                                                                            |
| `customer`          | `customer_restaurant_email_uq`, `customer_restaurant_phone_uq`                            | One guest per address and per number in a restaurant.                                                                                      |
| `customer`          | `customer_unsubscribe_token_uq`, `customer_referral_code_uq`                              | Tokens and `/r/{code}` are unique.                                                                                                         |
| `campaign`          | `campaign_welcome_uq`, `campaign_birthday_uq`, `campaign_referral_uq` (partial on `type`) | One of each automation per restaurant.                                                                                                     |
| `campaign_run`      | `campaign_run_live_uq` (`where status = 'running'`)                                       | One live run per campaign.                                                                                                                 |
| `campaign_run`      | `campaign_run_day_uq` (`where local_date is not null`)                                    | One birthday run per restaurant-local day.                                                                                                 |
| `campaign_run`      | `campaign_run_id_campaign_uq`                                                             | Target of `offer_run_campaign_fk` and `message_run_campaign_fk`: an offer or message cannot cite another campaign's run.                   |
| `referral_reward`   | `referral_reward_friend_uq`                                                               | One reward per friend, ever.                                                                                                               |
| `offer`             | `offer_token_uq`                                                                          | The `/go/{token}` credential.                                                                                                              |
| `offer`             | `offer_customer_send_uq` on `(customer_id, coalesce(run_id, reward_id, campaign_id))`     | One offer per guest per send: the welcome once, each run once, each reward once. Issue with `on conflict do nothing` and adopt the winner. |
| `offer_item`        | `offer_item_offer_template_uq`                                                            | Topping an offer up is idempotent.                                                                                                         |
| `message`           | `message_offer_claim_uq` (`where kind <> 'welcome'`)                                      | One send per offer, kind and channel. A row in any status blocks a second.                                                                 |
| `message`           | `message_run_claim_uq` (`where run_id is not null`)                                       | One send per guest, channel and run.                                                                                                       |
| `demo_lead`         | `demo_lead_email_uq`                                                                      | One lead (and one alert) per address.                                                                                                      |

Schema decisions a reader might undo:

- `referral_reward` is the reward claim and `offer.reward_id` points at it, so a referrer's
  several rewards are several sends under `offer_customer_send_uq`.
- `message.kind` names the send (`welcome`, `birthday`, `broadcast`, ...); there is no retry
  counter. "Send again" moves a `failed` row back to `pending` with one conditional UPDATE
  (`where status = 'failed'`) and sends it through `deliver`.

### Access

```ts
// src/lib/server/auth.ts
interface SessionUser { id: string; email: string; name: string; role: 'admin' | null }
const CODE_EXPIRY_SECONDS = 600;
function auth(): Auth; // Better Auth for the current database; throws outside dev if misconfigured
function authConfigProblem(secret: string, origin: string): string | null; // what auth() refuses
function authHandler(request: Request): Promise<Response>; // /api/auth/*: get-session, sign-out, else 404
function sessionUser(headers: Headers): Promise<SessionUser | null>;
function requestSignInCode(email: string, ip: string): Promise<'sent' | 'limited'>;
function verifySignInCode(email: string, code: string, ip: string): Promise<SessionUser | 'limited' | null>; // sets the cookie

// src/lib/server/guards.ts
function requireUser(): SessionUser;
function requireAdmin(): SessionUser; // 403 for anyone else
function requireRestaurant(slug: string): Promise<Restaurant>; // owner by membership, admin always
function requireRestaurantById(id: string): Promise<Restaurant>; // admin console
// the decisions, apart from the request:
function signedIn(user, { url, isRemoteRequest }): SessionUser;
function admin(user: SessionUser): SessionUser;
function restaurantFor(user, { slug } | { id }): Promise<Restaurant | undefined>;
function loginUrl(target: URL): string; // '/login?next=...'
function safeNext(target: string | null | undefined): string | null; // validate ?next=
```

- Signed out: a page request redirects to `/login?next=<path>`; a remote call gets 401. A
  signed-in user without access to a restaurant gets 404, the same as a restaurant that does not
  exist.
- Roles: `user.role` is `'admin'` or null. Owners are `restaurant_member` rows.
- Codes go only through `requestSignInCode` and `verifySignInCode`, behind rate limits: requests
  (10 an hour per client, 5 per address from one client and 20 from all, 500 sent a day overall,
  which only an account's address spends) and wrong guesses (5 an hour per address from one
  client, 20 per client over all addresses). Three wrong guesses use a code up, so without the
  second pair one client could spend every code sent to an account; there is no cap on guesses
  by address alone, which would be the same lockout, so many clients at once still can.
  Every other Better Auth endpoint answers 404, an unknown address is sent nothing and answers
  the same in the same time (the email goes out through `waitUntil`), and codes are stored hashed
  and work once.
- Outside dev, `auth()` refuses to create the instance without `ORIGIN` or with a
  `BETTER_AUTH_SECRET` under 32 characters, naming the variable, so nobody can sign in; cookies
  are `Secure`. In dev with no `ORIGIN` the base URL accepts `localhost`, `*.localhost` and
  `127.0.0.1` on any port.
- `(site)/login/`: two remote `form`s in `login.remote.ts` (`requestCode`, `verifyCode`) that work
  without JavaScript; a good code goes to `safeNext(?next)`, else `homeFor(email)` (`/admin` for an
  admin, `/dashboard` for anyone else), and the page sends a signed-in visitor the same way. The
  header signs out through `signOut` in `src/lib/components/header/session.ts`.
- `scripts/create-admin.ts` (`npm run admin:create -- EMAIL "Name"`) makes an address an admin of
  the database at `DATABASE_URL`, adding the account or promoting it; a second run changes
  nothing. It is how a deployment gets its first admin.
- `src/lib/server/contact.ts`: the `/contact` form's checks and send (`contactProblems`,
  `sendContactMessage`), to `LEAD_NOTIFY_EMAIL` or else `brand.contactEmail`. Stores nothing.
- `/sitemap.xml` and `/robots.txt` are routes on the request's origin, so no domain is configured.

### Limits: `src/lib/server/rate-limit.ts`

```ts
function consumeRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
  charge?: boolean, // false: count nothing, say whether one more use fits
): Promise<boolean>;
function contactKey(value: string): Promise<string>; // 16 hex of SHA-256 over BETTER_AUTH_SECRET and an email or number
function sweepRateLimits(now: Date): Promise<number>; // windows older than two days, hourly
// src/lib/server/client-address.ts
function clientKey(address: string): string; // IPv6 cut to its /64, IPv4-mapped to IPv4
```

One fixed-window counter per key in `rate_limit`, one upsert per call, no refunds. Namespace keys
by purpose: `signin:…`, `signup:…`, `welcome-text:…`, `contact:…`, `lead:…`, `redeem:…`,
`referral:…`, `places:…`, `broadcast:day:…`, `sms:day:…`, `test-send:…`, `run-retry:…` (a stalled
run's one waiting retry). A client address goes in
through `clientKey`, an email or number only through `contactKey`, so the table holds digests,
never an address or number as typed. Check the narrowest key first, so a client over its own cap
spends nothing others share. The hourly `rate-limits` job deletes spent windows.

### Logs: `src/lib/server/error-code.ts`

```ts
function scrub(text: string): string; // emails and phone numbers struck out, 200 characters
function rootCause(e: unknown): unknown; // the failure behind a wrapper, such as Drizzle's "Failed query"
function errorCode(e: unknown): string; // the root cause's code (and constraint), else class + scrubbed message
```

A database error's detail quotes the row it refused and a provider's message can quote the
recipient, so a server log names a failure through `errorCode(e)`, or `scrub(text)` for a
provider's text, never the error object whole. Email logs carry no subject.

### Files: `src/lib/server/uploads.ts`

```ts
function getUpload(key: string, options?: ReadOptions): Promise<StoredUpload | null>;
function uploadResponse(object: StoredUpload, headers?: Record<string, string>): Response; // nosniff
function replaceUpload(
  upload: Upload,
  point: () => Promise<unknown>,
  oldKey: string | null,
): Promise<'store' | 'point' | null>; // the failed step, or null
function removeUpload(key: string, clear: () => Promise<unknown>): Promise<boolean>;
```

Store, then point the row, then delete the old object: a failure can orphan an object but never
leave a row naming a missing one. `npm run dev` gets a local R2 bucket from the adapter's
emulation (persisted under `.cloudflare/`); there is no fallback binding.

### Sending

```ts
// src/lib/server/email/send.ts
interface Email {
  to: string | string[];
  subject: string;
  html: string;
  text: string;
  fromName?: string;
  replyTo?: string;
  headers?: Record<string, string>;
  tags?: { name: string; value: string }[];
  idempotencyKey?: string;
}
type EmailOutcome =
  | { status: 'sent'; id }
  | { status: 'throttled'; error }
  | { status: 'unconfigured' }
  | { status: 'failed'; error };
function sendEmail(email: Email): Promise<EmailOutcome>; // never throws; `failed` outside SEND_ONLY_TO
function isEmailConfigured(): boolean;

// src/lib/server/sms/send.ts
type SmsOutcome =
  | { status: 'sent'; id }
  | { status: 'throttled'; error }
  | { status: 'opted-out'; error } /* Twilio 21610 */
  | { status: 'unconfigured' }
  | { status: 'failed'; error }; // a Twilio error leads with its code: "21211: ..."
function sendSms(to: string, body: string): Promise<SmsOutcome>; // never throws
function isSmsConfigured(): boolean;

// src/lib/server/email/sign-in-code.ts
function signInCodeEmail(to: string, code: string, expiresMinutes: number): Email;
```

These are the only two modules that call a messaging provider. Unconfigured in a build, they call
nothing and return `unconfigured`; in a development build they print the message and return
`sent` instead (the console transport, below).

#### Composing: `src/lib/server/messages.ts`

```ts
interface Gift {
  description: string;
  promoCode: string | null;
}
type GuestMessage =
  // `kind` is the `message.kind` that records it
  | { kind: 'welcome' | 'reminder'; token: string; gifts: Gift[] } // the pick alone once made
  | { kind: 'birthday'; token: string; gift: Gift }
  | { kind: 'review-request'; token: string } // needs restaurant.googleReviewUrl
  | { kind: 'referral-invite'; referralCode: string; reward: string; cap: number }
  | { kind: 'referral-reward'; token: string; gift: Gift; friendName: string }
  | { kind: 'broadcast'; copy: { subject; body; smsBody }; offer: { token; gift } | null };
// Sender: a restaurant row (name, slug, logoKey, accent, contactEmail, address, redemption,
// orderingUrl, orderingPhone, googleReviewUrl).
type Recipient = Pick<Customer, 'name' | 'unsubscribeToken'>; // a customer row
interface Composed {
  email(): GuestEmail;
  sms(): string;
} // rendered lazily
function compose(message: GuestMessage, from: Sender, to: Recipient, origin: string): Composed;
function previewMessage(message, from, origin, opts?: { texts?: boolean; to?: Recipient }): Preview;
function letterhead(from: Sender, origin: string): Omit<Letterhead, 'unsubscribeUrl'>;
const SAMPLE_GUEST: Recipient; // previews and test sends
const DEFAULT_REWARD_CAP = 5; // `campaign.reward_cap` when null
```

`origin` is the public origin the links point at (a page's own, or `ORIGIN` in a job request);
every link comes from `#lib/guest-links` (`signupUrl`, `offerUrl`, `reviewUrl`, `referralUrl`,
`unsubscribeUrl`, `resubscribeUrl`, `logoUrl`), the only place those paths are spelled. Guest
email layout is `email/templates/layout.ts`: the `markup` tagged template escapes every
value but `Html` (named so oxfmt does not reformat the markup),
`guestEmail` adds the reason, "Sent by {brand.name} on behalf of ...", the restaurant's postal
address (else `brand.postalAddress`), the unsubscribe link, a `List-Unsubscribe` header (a link
only: there is no `List-Unsubscribe-Post` one-click endpoint) and `color-scheme: light`. Operator mail uses `operationalEmail({ to, subject, heading, paragraphs,
action?, preheader?, replyTo? })`, with `codeBlock`, `detailRows`, `linkBlock` as
paragraphs. Texts are `sms/templates.ts` over `#lib/sms`: GSM-7, one segment, the restaurant's
name (24 characters) first, the code, link and "Reply STOP to opt out" never trimmed. A gift's
description that has to shorten ends on a whole word and a full stop (`asSentence`); an owner's
broadcast copy is never cut and runs to a second segment if its budget moved under a saved draft.
`gsm7` drops emoji and letters that are not Latin: a broadcast text with nothing `legible` left is
refused on save, the composer says when some of it is `dropped`, and a guest's name that would lose
letters is not used.

#### Who may be sent what: `src/lib/server/eligibility.ts`, `src/lib/server/use-rule.ts`

```ts
// eligibility.ts: row predicates and the same rules as SQL over customer/restaurant/offer
function canEmail(r: { pausedAt }, c: { emailOptedOutAt }): boolean;
function canSms(r: { pausedAt }, c: { smsConsentAt; smsOptedOutAt }): boolean;
function sendsAutomations(r: { pausedAt; isDemo }): boolean; // follow-ups, birthdays, broadcasts
function emailReachable(): SQL;
function smsReachable(): SQL;
function reachableOn(channels: Channels, open?: OpenChannels): SQL;
function recentText(): SQL; // over `message`: counts toward `TEXT_LIMIT` (`#lib/sms`)
function underTextLimit(): SQL; // over `customer`: room for another text
function restaurantAutomates(): SQL; // not paused and not demo
type NotReached = (channel: Channel) => SQL;
function notSentInRun(runId: string | SQLWrapper): NotReached; // a run's claim
function notSentForOffer(kind: MessageKind): NotReached; // a stage's claim; any status blocks
function owedOn(channels: Channels | SQLWrapper, notReached: NotReached, open?: OpenChannels): SQL;
function owedColumns(channels, notReached): { owesEmail: SQL<boolean>; owesSms: SQL<boolean> };
function configuredChannels(): { email: boolean; sms: boolean }; // with a provider configured
function offerBlocksSend(kind, stamps): 'offer-used' | 'offer-unused' | null;
function offerAwaits(kind): SQL;
function canRequestReview(r: { pausedAt; googleReviewUrl }): boolean;

// use-rule.ts: "used" by redemption mode; `USE_WORDING` lives in `#lib/redemption`
function usedWhere(mode: Redemption): SQL; // over `offer`
function countUsed(mode: Redemption): SQL<number>;
function qualifiedAt(): SQL<Date | null>; // per row's restaurant; needs `restaurant` joined
function firstUsedAt(): SQL<Date | null>;
function useRate({ used, issued }): number | null;
```

#### Sending: `src/lib/server/delivery.ts`

```ts
interface Leg {
  channel: Channel;
  kind: MessageKind;
  restaurant: Pick<Restaurant, 'id' | 'isDemo'>;
  customer: Pick<Customer, 'id' | 'email' | 'phone'>;
  campaignId: string;
  offerId: string | null;
  runId?: string | null;
  message: Composed;
  // after the claim, before the call: skip settles the row, release gives the claim back
  recheck?: () => Promise<'send' | 'skip' | 'release'>;
}
type DeliveryOutcome =
  | { status: 'sent' }
  | { status: 'failed'; error }
  | { status: 'skipped'; reason: 'opted-out' | 'undialable' | 'ineligible' | 'text-limit' }
  | { status: 'unsent'; reason: 'throttled' | 'unconfigured' | 'capped' | 'paused' } // claim released
  | { status: 'claimed-elsewhere' };
interface SendBudget {
  left: number;
} // provider calls this request may still make
function sendBudget(): SendBudget; // SENDS_PER_REQUEST; blank is 40 in a build, 10,000 in dev
function deliver(leg: Leg, budget?: SendBudget): Promise<DeliveryOutcome>; // spends one per call
function sendAgain(
  restaurantId: string,
  messageId: string,
  origin: string,
): Promise<SendAgainOutcome>; // never `paused`
function sweepStaleClaims(): Promise<number>; // pending for over 15 minutes
const SMS_DAILY_CAP = { restaurant: 500, demo: 100, global: 1500 };

// src/lib/server/sms-countries.ts
function textable(e164: string): boolean; // SMS_COUNTRY_CODES; blank or unreadable is 1
function untextableMessage(): string; // the signup form's words under the phone field
```

- Every kind but the welcome inserts a `pending` row against `message_offer_claim_uq` or
  `message_run_claim_uq` and commits before the provider call; a conflict is
  `claimed-elsewhere`. The welcome has no claim index and records its row after the send.
- Settles `sent` (provider id), `failed` (ambiguous, bounded error) or `skipped` (the re-check
  found the offer's state or an opt-out against it; a number that does not parse or is outside
  `SMS_COUNTRY_CODES`, as `undialable`; or Twilio 21610, which also stamps
  `customer.sms_opted_out_at`). A definite throttle, `unconfigured`, a daily text cap, or a
  re-check that finds the restaurant paused deletes the claim (still owed); for the welcome a
  throttle or cap is recorded `failed`.
- **Text limit.** A guest gets at most `TEXT_LIMIT` (6) texts from one restaurant in any 30 days,
  as signup and the legal pages promise. `owedOn` and `audienceSize` leave texts to a guest at the
  limit out, and `deliver` counts again after the claim, in-flight texts included: over it
  (`text-limit`), a follow-up or reward is given back, owed once there is room, and a run's text is
  settled `skipped`. Email is not limited.
- Every loop that sends checks `budget.left` before a new leg or offer and leaves the rest owed;
  `deliver` spends one per provider call. The comments on `SendBudget` in `delivery.ts` say why
  and give the numbers.
- Email carries `idempotencyKey: 'message/' + id` and a `message_id` tag. Texts count against
  `sms:day:{restaurantId}` then `sms:day:all`, no refunds.
- `sendAgain` re-checks consent, pause, a stopped campaign or run and the offer, rebuilds the
  message from the row, then moves `failed` to `pending` with one conditional UPDATE that also
  dates the claim now, so `sweepStaleClaims` cannot settle a retry still in flight. A welcome has
  no claim index, so only its oldest failed row is retried: when another welcome to the guest on
  that channel is `sent` or `pending`, or an older one is `failed`, the row is settled `skipped`
  and nothing is sent.
- `email-preference.ts`: `subscriptionFor(token)` (404 if unknown), `unsubscribe(token)`,
  `resubscribe(token)`, `confirmResubscribe(guest, restaurant, origin): Promise<boolean>`
  (operational, no row).
- `src/routes/api/resend/+server.ts` calls `receiveResendWebhook(body, headers)`
  (`email/webhook.ts`): verified with `resend.webhooks.verify` (401 when bad or unconfigured);
  bounce, failure and suppression mark the row `failed`; a complaint opts the guest out of email
  only if newer than their consent; unknown ids answer 200.

### Guest loop

```ts
// src/lib/server/offers.ts
function campaignGifts(campaignId: string, q?: Db | Tx): Promise<GiftTemplate[]>; // live templates, in order
function issueOffer(q: Db | Tx, target: IssueTarget): Promise<{ offer: Offer; created: boolean }>;
function topUpOffer(q: Db | Tx, offerId: string, templates: GiftTemplate[]): Promise<void>; // while unpicked
function giftsOf(offerId: string, q?: Db | Tx): Promise<OfferGift[]>; // the pick alone once picked

// src/lib/server/enrollment.ts
function signupPolicy(r: Pick<Restaurant, 'id' | 'isDemo'>): SignupPolicy; // the demo's differences
function attributionFor(r, { via, ref }): Promise<Attribution>; // a friend's code beats a partner key
function restaurantBySlug(slug: string): Promise<Restaurant | undefined>;
function welcomeOf(restaurantId: string): Promise<Campaign | undefined>;
function enroll(r: Restaurant, input: SignupInput, context: SignupContext): Promise<EnrollOutcome>;

// src/lib/server/doors.ts (each door is ONE conditional UPDATE: stamp + pick, first write only)
function openOffer(
  token,
  { prefetch },
): Promise<Gone | Redirect | { kind: 'page'; view: OfferView }>;
function stampClick(token, itemId): Promise<Gone | Redirect | Refused>;
function stampCall(token, itemId): Promise<Gone | { kind: 'called' } | Refused>;
function redeem(token, itemId, clientAddress): Promise<Gone | { kind: 'redeemed' } | Refused>;
function reviewDestination(token: string): Promise<string | null>;

// src/lib/server/referrals.ts
function findReferrer(restaurantId: string, code: string): Promise<Referrer | undefined>;
function followReferralLink(code: string, clientAddress: string): Promise<ReferralLink>; // /r/[code]
function shareableReferral(r, guest): Promise<{ code; reward } | null>; // programme live, under the cap

// shared with the browser
// src/lib/signup.ts: signupSchema (name to 80, email to 254), SIGNUP_MESSAGES, birthdayOf(month, day)
// src/lib/redeem-window.ts: REDEEM_WINDOW_MS, isLive, remainingMs, countdown (an age, not a clock)
// src/lib/demo.ts: DEMO_OFFER_COOKIE ('regulars_demo_offer', httpOnly, 7 days), set on a demo signup
```

- Signup refuses a number outside `SMS_COUNTRY_CODES` before anything is read or written, as
  `untextable`, which `signup.remote.ts` puts under the phone field. It matches by email, then by
  phone (not in the demo). Caps (per client address first, then per inbox on file, then per day)
  are checked before any write. The welcome text has its own: 5 an hour per client, 3 an hour
  and 5 a day per number across restaurants, and `WELCOME_TEXTS_PER_DAY` (500, a third of the
  global text cap) from every signup together; a refusal skips the text and the email still
  goes. An opted-out address gets a resubscribe link and nothing else changes. A new guest, the offer and its gifts are one transaction; the
  `(customer_id, coalesce(run_id, reward_id, campaign_id))` unique index makes a double submit
  adopt the first offer, and `topUpOffer` adds gifts the welcome gained since. Credit (partner or
  friend) is written on insert only. The welcome then goes through `compose` and `deliver`: email
  to whoever is matched, the text to a new guest only.
- Guest pages work without JavaScript. Signup and the doors are remote `form`s (the online door's
  off-origin `redirect(303, url, { external: true })` works both ways); the gift choice is
  `?gift=`, the confirm step `?gift=&redeem`, both links the server load ignores. The three doors
  are one empty form each on `/go/[token]`, posted by every ticket's buttons with `form=` and the
  gift as the button's value; the token is the page's URL. The call door dials in the form's
  synchronous `onsubmit` (a browser opens `tel:` only inside the tap).
- `/r/[code]` and `/review/[token]` are load-only pages (no `+page.svelte`) so a dead link shows
  the chrome-free guest error page. Link scanners: `HEAD` and prefetch headers on `/go` redirect
  without stamping.

### Follow-ups

```ts
// src/lib/stages.ts (shared with the browser: the handbook figure, the campaign screens)
type StageKind = 'reminder' | 'review-request' | 'referral-invite';
const STAGE_TIMING: Record<StageKind, { after: 'issue' | 'use'; opens; closes; hours }>; // ms
const STAGE_ORDER: StageKind[]; // invite, review request, reminder
const REWARD_LOOKBACK_DAYS: number;
const BIRTHDAY_SEND_HOUR = 9;

// src/lib/server/stages.ts
const STAGES: Record<StageKind, Stage>; // follows, textSwitch, applies, message(row), ledgeredUnder(row)
function stageOfSwitch(type: CampaignType, column: ChannelColumn): StageKind | null;
function dueFor(kind: StageKind, now: Date, open: OpenChannels): Promise<StageRow[]>; // every restaurant, one query
function countOwedTexts(kind, { restaurantId, campaignId? }, now): Promise<number>;
function stillOwed(kind: MessageKind, offerId, channel): Promise<'send' | 'skip' | 'release'>; // a leg's recheck

// src/lib/server/sequence.ts (the hourly job's entry point)
function runFollowUps({ now, origin, deadline, budget? }): Promise<Record<string, number>>;
// { due, sent, failed, skipped, unsent, rewards, errors, stopped }

// src/lib/server/referral-rewards.ts
function dueRewards(now: Date, open?: OpenChannels): Promise<DueReward[]>;
function countOwedRewardTexts(restaurantId: string, now: Date): Promise<number>; // for the text switch
function claimReward(row): Promise<{ offerId } | null>; // reward row + offer, one transaction
function referralFunnel(restaurantId: string): Promise<{ invited; joined; qualified; rewarded }>;

// src/lib/server/reviews.ts (the hourly job's other entry point)
function snapshotReviewCounts(now: Date): Promise<Record<string, number>>; // { due, written, missing, errors, unconfigured }

// src/lib/server/automations.ts (the owner's automation screens)
function listAutomations(restaurantId: string): Promise<AutomationState[]>; // welcome, birthday, referral
function switchAutomation(restaurantId, type, on: boolean): Promise<SwitchResult>; // the welcome is always on
function switchTexts(restaurantId, type, column: ChannelColumn, on: boolean): Promise<TextSwitchResult>;
function textSwitchCount(restaurantId, type, column, now?): Promise<number>; // texts it would make due now, rewards included
function setRewardCap(restaurantId: string, cap: number): Promise<boolean>; // 1 to REWARD_CAP_MAX (50)
```

- **Stages.** The reminder follows welcome, birthday and reward offers 4 to 7 days after issue
  while unused, on the issuing campaign's `reminder_channels`. The review request follows a
  welcome offer 1 to 3 days after first use (`least(clicked_at, redeemed_at)`) when the
  restaurant has a Google review URL, on the welcome's `review_channels`. The referral invite
  follows a welcome offer 1 hour to 1 day after first use, for a guest with no partner, while
  the programme is active and has a live gift, 09:00 to 21:00 restaurant-local, on the
  programme's `channels`. Windows are `now - closes < clock <= now - opens` and the invite
  closes where the review request opens. Demo and paused restaurants get none.
- **A run** pays rewards, then each stage in `STAGE_ORDER`: one selection per stage across
  restaurants (at most `STAGE_BATCH` rows, the rest an hour later), then a leg per owed
  channel through `deliver`, each its own claim (`message_offer_claim_uq`; a row in any status
  blocks) and re-checked after the claim: the offer's state or the guest's reachability settles it
  `skipped`; a pause gives the claim back, so the guest is still owed after a resume. No new leg
  starts after `deadline` or once the request's provider calls are spent (`stopped: 1`). A
  throttle or missing provider closes that channel for the rest of the run,
  a daily text cap closes texts at that restaurant; those guests stay owed. When a full page was
  selected and a channel closed during it, the stage selects again without what is closed, so one
  capped restaurant's backlog never hides the others. A selection that throws costs only its stage.
- **Ledger.** Reminders and review requests go under the offer's campaign; the invite under the
  referral campaign with `offerId` the guest's welcome offer; a reward under the referral
  campaign with `offerId` the reward's own offer.
- **Rewards.** A friend qualifies when their welcome offer counts as used by the restaurant's
  doors (`qualifiedAt`) within `REWARD_LOOKBACK_DAYS`, at the same restaurant as the referrer
  (never themselves). `claimReward` locks the referrer's row, inserts the `referral_reward` (one
  per friend by `referral_reward_friend_uq`, refused at the cap, default 5) and issues the offer
  from the programme's first live gift with `issueOffer({ rewardId })`, in one transaction. A
  reward is claimed only when a leg can go now, so an unreachable referrer spends no slot; a
  claimed reward whose message was given back is sent on a later run, while its gift is unused.
- **Review counts.** One `review_count_entry` per restaurant-local day for each restaurant
  with a place id that is neither paused nor the demo, only with `GOOGLE_PLACES_API_KEY`, through
  `placeReviewStats`; a reading without a count writes nothing. Daily ceiling: 1,000
  readings (`places:readings`).

### Runs, campaigns and jobs

```ts
// src/lib/server/runs.ts: a campaign_run (a broadcast, or a day's birthdays) worked in batches
const BATCH_SIZE = 20; const BATCH_BUDGET_MS = 20_000; const BATCH_DELAY_SECONDS = 2;
const STALLED_DELAY_SECONDS = 900; // a stalled queued run's next try
type BatchStatus = 'more' | 'closed' | 'stopped' | 'stalled';
interface BatchResult { status; sent; failed; skipped; unsent; errors } // legs
// what a request lends its batches; `closed`: channels it found shut, which later batches skip
interface Pass { origin: string; deadline: number; budget?: SendBudget; closed?: Set<Channel> }
function openDayRun(campaignId, localDate: string, planned: () => Promise<number>): Promise<Run | null>;
function runAudience(run, campaign): { where: SQL; notReached: NotReached }; // over `customer`
function openFor(channels: Channels): OpenChannels; // the campaign's channels that have a provider
function sendBatch(runId: string, pass: Pass): Promise<BatchResult>; // one batch; closes when done
function driveRun(runId: string, pass: Pass): Promise<BatchCounts & { status: BatchStatus | 'queued' }>;
function stepRun(runId: string, origin: string): Promise<BatchResult>; // the queue's: a batch, then the next queued
function resumeRuns(restaurantId, { origin, deadline }): Promise<void>; // a resumed restaurant's sending broadcasts
function runCounts(runIds: string[]): Promise<Map<string, { reached; sent; failed; skipped; pending }>>;
function owedCount(runId: string): Promise<number>; // a running run's countdown

// src/lib/server/queue.ts (the one module reading `SENDS`; ignored under `npm run dev`)
function queueBound(): boolean; // SENDS bound, and JOBS_SECRET and ORIGIN set
function enqueueBatch(runId: string, delaySeconds = 0): Promise<boolean>; // false: send inline

// src/lib/server/broadcasts.ts (every function takes the restaurant first)
const SENDS_PER_DAY = 10; const MAX_RECIPIENTS = 20_000;
function saveBroadcast(r, input: BroadcastInput, origin, campaignId?): Promise<{ id } | Problems>;
function deleteDraft(restaurantId, campaignId): Promise<boolean>;
function audienceSize(restaurantId: string, channels: Channels): Promise<number>;
function scheduleBroadcast(r: Restaurant, campaignId, when: string /* datetime-local */, now?): Promise<StartOutcome>;
function sendNow(r: Restaurant, campaignId, { origin, deadline }): Promise<StartOutcome>;
function cancelBroadcast(restaurantId, campaignId): Promise<boolean>; // scheduled or sending, with its run
function startDueBroadcasts({ now, origin, deadline, budget? }): Promise<Record<string, number>>; // the hourly job's
const START_MESSAGES: Record<StartRefusal, string>;

// src/lib/server/birthdays.ts
function runBirthdays({ now, origin, deadline, budget? }): Promise<Record<string, number>>;

// src/lib/server/campaigns.ts (the owner's campaign screens)
function listCampaigns(r: { id; redemption }): Promise<CampaignSummary[]>; // every type, newest first
function getCampaign(r, campaignId): Promise<CampaignDetail | undefined>; // runs (newest 30) and gifts with figures
const GIFT_LIMIT = { welcome: 5, birthday: 1, referral: 1 };
function listGifts(restaurantId, campaignId: string | null, { retired? }?, q?: Db | Tx); // null: the library
function addGift(restaurantId, campaignId: string | null, input: GiftInput): Promise<{ id } | GiftProblems>;
function editGift(restaurantId, templateId, input): Promise<{ saved: true } | GiftProblems>;
function moveGift(restaurantId, templateId, 'up' | 'down'): Promise<boolean>;
function retireGift(restaurantId, templateId): Promise<{ retired: true } | GiftProblems>;
function restoreGift(restaurantId, templateId): Promise<{ restored: true } | GiftProblems>;

// src/lib/server/jobs.ts
function runJob(name: JobName, work: () => Promise<Record<string, number>>): Promise<JobOutcome>; // never throws
function runHourly({ now?, origin }): Promise<Record<string, JobOutcome>>;
function authorizeJobRequest(request: Request): Promise<void>; // 404 without JOBS_SECRET, 401 wrong bearer
function jobOrigin(jobs: JobName[]): Promise<string>; // ORIGIN, else a 500 recorded against `jobs`
function jobsPanel(): Promise<{ jobs; secretConfigured; queueBound }>; // every job's last run, for /admin and /admin/jobs
```

- **A run's batch** selects up to `BATCH_SIZE` guests the run owes on a channel that has a
  provider (`owedOn` with the run's `notReached`), issues each one's offer with
  `issueOffer({ runId })` before the claim (an interrupted batch's offer is adopted), and sends
  each leg through `deliver`, whose `message_run_claim_uq` claim makes a redelivered or
  overlapping batch send nothing twice. A refusal that would repeat (`unsent`, a pause aside)
  closes that channel for the rest of the request (`pass.closed`), and the batch selects again
  without it, so guests owed only the closed channel get no offer and never hold back the guests
  behind them. A batch stops at `deadline` or the request's call budget. The batch that finds
  nobody owed and no claim pending closes the run, and a broadcast's campaign `sending` to
  `sent`, in one statement. A batch that could send nothing on any channel (a throttle, the
  day's text cap, no provider) is `stalled`, and the run stays open; `stepRun` queues it again
  after `STALLED_DELAY_SECONDS` while the run has sent something, or started, within the last
  day. One retry waits at a time (`run-retry:{runId}`), so a run the hourly job also picks up
  while it is stalled gets no second chain; one that starts sending again before its retry lands
  can have two until it closes, which the claims make harmless.
- **Audiences.** A broadcast's is the list at the run's `started_at`, reachable on a channel it
  uses; a birthday's is the restaurant's guests born on the run's `local_date` (so Feb 29 only
  in a leap year), each reached once a year per channel across the automation's runs.
- **Two drivers.** With `SENDS` bound and `JOBS_SECRET` and `ORIGIN` set (`queueBound`; without
  either, `/api/jobs/send-batch` would refuse every batch), `driveRun` queues the first batch and
  the jobs Worker posts each message to `/api/jobs/send-batch`, whose `stepRun` sends one batch
  and queues the next. Otherwise (dev, tests, a deployment without the queue or either
  variable), `driveRun` loops `sendBatch` until the run is done, stuck, past `deadline` or out of
  calls. It does the same when the queue refuses the first message, then queues what is left.
  Birthdays always run inline in the hourly job.
- **Broadcasts.** Draft, then scheduled (a local time, in the future) or straight to `sending`.
  A start re-checks the campaign is still a draft or schedule, the restaurant is neither paused
  nor the demo, the gift is a live library gift, a channel has a provider, and 1 to 20,000
  guests reachable on a channel that has one; leaving draft spends one of 10 starts a day
  (`broadcast:day:{id}`, no refund). The move to `sending` and the run's insert are one transaction. Editing is allowed only while
  draft or scheduled, checked in the UPDATE. The hourly job starts due schedules after the same
  checks, the daily allowance aside (it was spent leaving draft); one that fails them (a retired
  gift, no provider, nobody or more than 20,000 to send to) goes back to `draft` with no
  schedule (`refused`) and is not retried, and a paused restaurant's schedule waits. Both moves
  hold only while the campaign is still scheduled and due, so an owner who moves the time while
  the job runs keeps the new one. The job also drives every sending run with no message for 10
  minutes (a lost message, the text cap, no provider, a pause). Resuming a paused restaurant
  (`setPause` in `restaurant.remote.ts`) drives its sending broadcasts again at once through `resumeRuns`; birthday runs are left out, so a missed day is
  not sent late.
- **Gifts.** An automation's set holds `GIFT_LIMIT` live gifts and never loses its last; the
  library (`campaign_id` null) holds the gifts broadcasts attach. Retire and restore, never
  delete; positions are rewritten in one statement. Adding, retiring and restoring lock the
  campaign row before counting the set, so two at once cannot break either limit.
- **Jobs.** `/api/jobs/hourly` runs `stale-claims`, `scheduled-campaigns`, `birthdays`,
  `follow-ups`, `review-counts`, `demo-purge` and `rate-limits` (`sweepRateLimits`, counted as
  `cleared`) through `runJob` under one
  five-minute deadline and one `SENDS_PER_REQUEST` budget; campaign batches get half of what is
  left of each and give back the calls they leave. Each job writes `job_run`
  (`last_started_at`, `last_finished_at`, `last_succeeded_at`, `last_error`, `last_counts`).
  `last_error` is the root cause's scrubbed message. `/api/jobs/send-batch` records each batch
  as `send-batch`, with how it ended (`more`, `closed`, `stalled`, or `paused` for a run that may
  not send). Both answer 404 without
  `JOBS_SECRET` and compare the bearer over SHA-256 digests. `/admin/jobs` shows the rows, says
  whether the schedule and the queue can reach this deployment, and runs the hourly job inline
  (`jobs.remote.ts`, links on the page's own origin); `/admin` shows only when an hourly
  job last ran and how many jobs failed.
- **The jobs Worker** (`workers/jobs/`, its own README) holds what the adapter's Worker entry
  cannot export: the cron trigger (shipped commented out, so the schedule is off) and the
  `SENDS` queue consumer. It has no database and imports nothing from the app: each tick or
  message is a POST to `/api/jobs/*` over the `APP` service binding with `Authorization: Bearer ${JOBS_SECRET}`.
  Both routes take links from `ORIGIN` alone (`jobOrigin`) and answer 500 without it.

### Operator console

```ts
// src/lib/validation.ts (shared with the browser: the create form checks each step with it)
function restaurantProblems(input: Partial<RestaurantInput>): [RestaurantField, string][]; // checks only the keys given
function slugProblem(slug: string): string | null; // shape and RESERVED_SLUGS

// src/lib/server/restaurants.ts
function createRestaurant(input: RestaurantInput, logo?: File): Promise<{ id } | Problems>;
function updateRestaurant(id: string, input: RestaurantSettings): Promise<{ saved: true; stored } | Problems>;
function setPaused(id: string, paused: boolean): Promise<void>; // the wanted state; keeps the instant
function setupGaps(r, hasOwner: boolean): SetupCheck[] | null; // null for the demo
function restaurantCards(ids?: readonly string[]); // gaps and activity, by name; all without ids
function attention(card): number; // failed sends, then gaps, then the rest, the demo last

// src/lib/server/automations.ts
function createAutomations(t: Db | Tx, restaurantId: string, welcome: WelcomeGift): Promise<void>;

// src/lib/server/members.ts, admin-lists.ts, partners.ts, qr.ts, places.ts, upload-rules.ts, csv.ts
function inviteOwner(r, { name, email }, origin): Promise<InviteOutcome>; // account + membership + email
function removeOwner(restaurantId: string, userId: string): Promise<string | null>; // membership only
function listCustomers(restaurantId, query?, page?); function listOffers(restaurantId, { query, page, filter });
function customerCsv(restaurantId): Promise<string[][]>; function offerCsv(r); function leadCsv();
function addPartner(restaurantId, { name, key }); function setPartnerRetired(restaurantId, id, retired);
function findPartner(restaurantId, key): Promise<Partner | undefined>; // unknown key: join as direct
function qrDownload(target, name, 'png' | 'svg'): Promise<Response>; function cardDownload(r, p?);
function storeCard(card: Card, oldKey, file?): Promise<{ stored: true } | { problem }>;
function readLogo(file?): Promise<Checked>; function readCardPdf(file?): Promise<Checked>; // by their bytes
// src/lib/server/guests.ts: erasure of one guest and everything hanging off them
function forgetGuest(restaurantId: string, customerId: string): Promise<boolean>;
```

- `restaurants.ts` and its neighbours return `[field, message]` problems; a remote form hands
  them to `refuse(issue, problems)` (`src/lib/server/refuse.ts`), which turns each into
  `invalid(...)` on its field, `'form'` as the form's own message.
- A new restaurant is one transaction: the row (the unique slug refuses a taken one, answered on
  the slug field), then `createAutomations` with the welcome text: welcome and birthday active
  (the birthday on the welcome's words, no code), Refer a friend a draft at "$5 off $15", cap 5.
  The partial unique indexes on `campaign.type` refuse a second set.
- An online door needs an ordering site or a phone, on create and on save (`orderingUrl`'s
  field). The slug is never in the settings form.
- Lists page 25 at a time; a query that looks like a phone also matches by its digits. Column
  lists are explicit, so no export or page carries `offer.token` or `customer.unsubscribe_token`.
  The demo has no exports. Guest times are UTC; offer times are in the restaurant's zone.
- The name needs a Latin letter or a number (`legible`), since a text can carry nothing else and
  the name is its only sender. A time zone is any `Region/City` name Intl accepts, not only the
  picker's: runtimes list renamed zones differently, and Postgres reads every one of them.
- QR codes: `qrSvg` on screen, `qrPng` (hand-encoded, 300 DPI) or an SVG for downloads, both with
  the four-module margin, under
  `/admin/restaurants/[id]/qr/download` and `/qr/card` (`?partner=key`). One upload and removal
  form for every card (`src/lib/components/admin/cards.remote.ts`, keyed by the card's owner).
- Places lookups are remote `command`s (`src/lib/components/admin/places.remote.ts`), never
  queries: a cached query would replay keystrokes outside their billing session. Only what the
  operator sees in the form is stored.
- Logos: PNG, JPEG or WebP up to 2 MB, never SVG (it can carry script, and logos are served from
  our origin). `readLogo` knows the type by the file's first bytes, which also set the stored
  extension and content type; the browser's claim is ignored. `/logos/[key]` (immutable, `logo-*`
  keys only) for screens, `/[slug]/logo` (no-cache, a transparent pixel once removed) for email.
- Forgetting a guest (Customers, **Forget this guest**: `forgetCustomer` in `customers.remote.ts`,
  guarded by `requireRestaurantById`) is `forgetGuest`: in one transaction it deletes the
  referral rewards on either side (their reward offers go with them), the guest's messages and
  offers with their gifts, clears the referral link of any friend they brought, and deletes the
  guest. Gift lines and reward offers go by cascade; the rest is deleted by name, so an erasure
  never quietly keeps a row. A guest of another restaurant answers false, "no longer on this
  list". Rate-limit windows keyed by the guest's digest are left to expire.
- Failed sends reach the console twice: `admin.remote.ts` merges `failedSendCounts()` into the
  cards (a card with failures sorts first), and the restaurant layout's `failedSendCount(id)` is
  the Failed sends tab's badge.

### Operator sends and local development

```ts
// src/lib/server/failed-sends.ts
function listFailedSends(restaurantId, { query?, page? }?); // newest first, 25 a page, rows carry readError's fields
function failedSendCounts(): Promise<Map<string, number>>; // per restaurant, one grouped query
function failedSendCount(restaurantId: string): Promise<number>; // the rail's badge
type Retry = 'safe' | 'may-duplicate' | 'futile';
function sendAgainReport(restaurantId, messageId, origin): Promise<{ result: 'sent' | 'failed' | 'gone'; message }>;

// src/lib/server/console-transport.ts (development builds only)
function consoleBlock(channel: 'email' | 'text', to, text, subject?): string;
function printEmail(to, subject, text): { status: 'sent'; id: `dev-${string}` };
function printText(to, body): { status: 'sent'; id: `dev-${string}` };
```

- **The console transport.** In a development build (`import.meta.env.DEV`) with a provider's
  key unset, `sendEmail` / `sendSms` print the message to the terminal (recipient, subject, the
  text, then every link on its own line) and answer `sent` with a `dev-` provider id, and
  `isEmailConfigured` / `isSmsConfigured` (so `configuredChannels()`) report the channel open.
  The ledger row is an ordinary `sent` row; its `dev-` id says it was a local print. The check
  is written inline in `send.ts` so a build, where Vite makes `DEV` false, drops the branch and
  the module: a deployment without keys stays `unconfigured`. The suite swaps both modules for
  doubles; `email/send.spec.ts` checks the real ones on both sides (`vi.stubEnv('DEV', false)`).
- **Failed sends** (`/admin/restaurants/[id]/sends`, `sends.remote.ts`): the restaurant's
  `failed` rows newest first, searchable by guest, each with "Send again" (a remote `form` keyed
  by the row, the restaurant in a hidden field, guarded by `requireRestaurantById`). It calls
  `sendAgain`, the normal claim path; a refusal nobody can undo (campaign stopped, guest opted
  out, gift used or not, nothing left to send) settles the row `skipped` there, so it leaves the
  list. A pause or a missing review link leaves it failed. `readError` sorts each row's error:
  `futile` (a hard bounce, a suppressed address, an invalid number, a landline)
  shows `next`, what would help, and no button, and `sendAgainReport` refuses it before any
  provider call; `may-duplicate` (a timeout, or the stale-claim sweep's "no answer") asks the
  operator to confirm first; anything else, unmatched text included, is `safe`. The console's
  cards and the restaurant's rail count the same rows.
- **The seed** (`db/seed.ts`, plain Node, rows not app functions): an admin and two restaurants
  with one owner; the docblocks there list the contents. Stages whose time has not come are left
  owed, so over the following days the hourly job finds follow-ups to send; right after
  seeding it may find little or nothing. No table-card PDF (that needs an R2 object), and no demo
  restaurant: `/demo` builds Trattoria Sole on its first visit. `scripts/seed.ts` runs `seed`
  against `DATABASE_URL`, or migrates and seeds the PGlite file itself. Its accounts sign in with
  codes sent to example.com, so it refuses a `DATABASE_URL` whose host is not this machine unless
  given `-- --remote`; a deployment's first admin comes from `npm run admin:create`.

### Owner dashboard

```ts
// src/lib/server/dashboard.ts (the types live in src/lib/dashboard/stats.ts, browser-safe)
function dashboardStats(r: StatsRestaurant): Promise<DashboardStats>; // funnel, 180 days of local days, sources
function recentActivity(restaurantId: string): Promise<ActivityItem[]>; // last six, any range
function reachableRestaurants(user): Promise<{ id; name; slug }[]>; // admin: all; owner: memberships
function homeFor(email: string): Promise<'/admin' | '/dashboard'>; // where a sign-in lands
function hasSignups(restaurantId: string): Promise<boolean>;

// src/lib/server/owner-settings.ts
function saveOwnerDetails(
  r,
  { orderingUrl, orderingPhone, contactEmail },
): Promise<{ saved: true; stored: StoredDetails } | Problems>; // stored: what the page reseeds from
function saveAccent(restaurantId: string, key: string): Promise<boolean>; // a guest-accent key; amber is null
function saveLogo(r, file?): Promise<{ saved: true } | { problem }>;
function removeLogo(r): Promise<boolean>;

// src/lib/dashboard/ (pure): series.ts buckets and deltas, reviews.ts, sources.ts, change.ts
```

- `/dashboard` lists `reachableRestaurants` as `restaurant-card.svelte` with `chooser`; one
  restaurant and not an admin goes straight to it, an admin always sees the list.
- `/dashboard/[slug]` layout: the restaurant band (its name a switcher with several restaurants),
  the Results, Campaigns and Settings rail, and the 7/30/90 range in a `createContext`
  (`components/dashboard/range.svelte.ts`) that the band's control and `results.svelte` share.
  The range lives in the URL (`?range=7d` or `?range=90d`; the 30-day
  default is never written), set with a shallow `goto` that replaces the entry and loads nothing.
  The demo keeps its range in page state.
- Counts come from one query per figure family, grouped by `to_char(col at time zone tz)` by
  position, with `countUsed(mode)` for "used". Everything is read once for 180 days and sliced in
  the browser, so a range change makes no request. Ninety days groups by Monday weeks.
- `results.svelte` takes plain data (`stats`, `activity`, a bindable `range`) so the demo can hand
  it sample figures. Each chart has a "View as table" alternative. Net new reviews carry the last
  level over days without a reading and chart nothing without an opening level. Before the first
  signup the page shows the first-run block instead.
- Settings: three remote forms (ordering and reply-to, ink, logo) over `owner-settings.ts`. In an
  online mode the link and phone are mutually required; the refusal lands on the one being
  cleared. The redemption mode is read-only here.
- Downloads `qr` (PNG) and `qr/card` (PDF), with `?partner=key` for an active partner code,
  are private and `no-store`, guarded by `requireRestaurant(slug)`.

### Campaign screens

```ts
// src/routes/(site)/dashboard/[slug]/campaigns/campaigns.remote.ts
query getCampaigns(slug); // automations, one-off campaigns with live progress, gift library, audience

// .../campaigns/previews.server.ts: previewMessage and STAGE_TIMING in the owner's words
function automationPreviews(r, automation, origin): StagePreview[];
function broadcastPreview(r, copy, gift, origin): { email; sms };

// .../campaigns/automations/[type]/automation.remote.ts
query getAutomation({ slug, type }), getTextSwitchCount({ slug, type, column });
form switchOn, switchText, saveRewardCap;

// .../campaigns/[campaignId]/campaign.remote.ts ('new' is the id of a campaign not yet saved)
query getComposer({ slug, id }), previewCampaign({ slug, ...copy });
form saveCampaign, sendCampaign, scheduleCampaign, cancelCampaign, deleteCampaign, sendTest;

// src/lib/server/test-send.ts
const TESTS_PER_DAY = 20; // per restaurant (`test-send:{id}`)
function sendTestEmail(r, draft: { channels; subject; body; templateId }, to, origin): Promise<
  { status: 'sent' } | { status: 'refused'; reason: TestSendRefusal }
>;

// src/lib/components/campaigns/gifts.remote.ts, keyed by campaign id or LIBRARY
form addGift, editGift, moveGift, retireGift, restoreGift;
```

- `/dashboard/[slug]/campaigns`: the one-off campaigns newest first (`broadcast-list.svelte`), the
  three automations (`automation-cards.svelte`) and the gift library (`gift-set.svelte` with
  `LIBRARY`). The query refreshes every four seconds while a campaign is sending; a refresh that
  fails, here or on a campaign's own page, keeps the last figures and the next one tries again.
- `/campaigns/automations/[type]`: the on/off switch (the welcome has none), the gift set within
  `GIFT_LIMIT`, the text switches (`text-switch.svelte` reads `textSwitchCount` into its
  confirmation before turning one on), the figures, and every stage's email and text through
  `previewMessage` (`message-previews.svelte`). Referral adds the reward cap, `referralFunnel`
  and the partner codes with their QR and card downloads.
- `/campaigns/[campaignId]`: `composer.svelte` while a campaign is a draft or scheduled, with a
  septet count from `#lib/sms.js` against `smsBodyBudget` and a debounced `previewCampaign`
  (`preview-failed.svelte` loads a failed one again when the copy changes);
  `campaign-record.svelte` once it has started, refreshed every three seconds while it sends.
  Send and Schedule start the saved campaign, so they wait until the screen matches it. The page
  keys the composer to the loaded campaign, not the URL, so a new draft's redirect reseeds it.
- **Send me a test** (the composer's Preview card, `sendTest`) mails the email as it stands on
  screen, saved or not, to the signed-in user, subject prefixed "Test: ". It is not a guest send:
  no `message` row, no offer, the gift's link carries `SAMPLE_TOKEN` and opens nothing, and no
  `List-Unsubscribe`. Email only; a texts-only campaign and a retired gift are
  refused.
- Every form is keyed with `.for(id)`; a switch posts the state asked for. Refusals are the
  server's words, on their field or as the form's message.

### Demo

```ts
// src/lib/server/demo.ts
function ensureDemoRestaurant(): Promise<Restaurant>; // Trattoria Sole, built once, on the first demo visit
function demoVisit(cookies): Promise<{ restaurant; visitor: DemoVisitor | null }>; // ensure, purge, read the cookie
function demoMessages(r, visitor, origin); // the real welcome, then labelled previews of later messages
function demoResults(r, visitor): Promise<{ stats; activity }>; // real rows over the sample
function captureLead(input, ip): Promise<'saved' | 'limited'>; // demo_lead, LEAD_NOTIFY_EMAIL once
function deleteLead(id: string): Promise<boolean>; // one lead, by an admin on /admin/leads
function startOver(restaurantId, token): Promise<void>; // deletes the visitor's demo guest
function purgeDemo(now: Date): Promise<{ guests: number }>; // demo guests older than seven days

// src/lib/server/demo-baseline.ts (pure): sampleHistory(today), withSample(live), SAMPLE_ACTIVITY
// src/lib/components/demo/steps.ts (browser-safe): DEMO_STEPS, demoProgress, resumeStep, stepHref
```

- The demo runs on the real guest pages: when `restaurant.isDemo`, `/[slug]/vip` and
  `/go/[token]` add one explaining line and `demo-stepper.svelte` in GuestPage's `stepper` slot,
  which also holds the hub's links (messages, dashboard). Shared server modules branch on
  `isDemo` for the demo's caps and exclusions. The welcome is really sent, through `deliver`.
- `ensureDemoRestaurant` inserts on the slug with `onConflictDoNothing` in one transaction, so a
  second caller waits on the index and reads the first's restaurant. It refuses a slug held by a
  real restaurant. The online door opens `/demo/ordering`, the stand-in ordering site.
- The cookie `regulars_demo_offer` holds the visitor's offer token. `demoVisit` reads it only
  inside the demo restaurant, so a real guest's token is ignored, and drops a cookie that finds
  nobody. Progress (`none`, `joined`, `used`) picks the hub's resume step.
- The dashboard is `results.svelte` over `withSample(dashboardStats(r))`: a deterministic baseline
  of 180 days whose clicks and walk-ins never exceed the day's signups, plus the restaurant's
  real rows. Activity is the visitor's own events, then the sample's, never other visitors'.
- `purgeDemo` runs hourly (`demo-purge` in `jobs.ts`) and, since the schedule may be off, in
  `demoVisit` and in `enroll` on the demo (`tryPurgeDemo`, whose failure stops neither). Leads stay
  until an admin deletes them; asking again fills in a missing phone, nothing else. Lead capture is a remote form at the end of
  the dashboard, prefilled from the visitor, five an hour per client and 200 a day, and never
  gates a step.

### Routes

| Path                                       | Who               | Notes                                                                                                                                                                                                                 |
| ------------------------------------------ | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `(site)/`                                  | everyone          | The landing page, `/contact`, `/login`, `/privacy`, `/terms`, `/pitch` (the deck). Wears the site header.                                                                                                             |
| `(site)/demo`                              | everyone          | The demo hub, `/demo/messages`, `/demo/dashboard` and `/demo/ordering` (the stand-in ordering site). The guest steps run on the real guest pages.                                                                     |
| `(guest)/`                                 | guests            | `/[slug]/vip`, `/go/[token]`, `/r/[code]`, `/review/[token]`, `/unsubscribe`, `/resubscribe`. No site chrome, work without JavaScript: reads in `+page.server.ts`, writes with remote `form`s only (no form actions). |
| `/admin`                                   | admins            | The restaurant cards, `/admin/restaurants/new`, `/admin/leads`, `/admin/jobs`, `/admin/handbook`. `requireAdmin()`.                                                                                                   |
| `/admin/restaurants/[id]`                  | admins            | Settings and owners, `customers`, `offers`, `sends` (failed sends), `qr` (and `qr/partners/[key]`), with the CSV and QR downloads. `requireRestaurantById(id)`.                                                       |
| `/dashboard`, `/dashboard/[slug]`          | owners and admins | The chooser, then Results, `campaigns` (with `automations/[type]` and `[campaignId]`), `settings`, and the `qr` and `qr/card` downloads. `requireRestaurant(slug)`.                                                   |
| `/api/auth/*`                              | Better Auth       | `authHandler`: get-session and sign-out only; every other path answers 404.                                                                                                                                           |
| `/api/jobs/hourly`, `/api/jobs/send-batch` | the jobs Worker   | `authorizeJobRequest`: 404 without `JOBS_SECRET`, 401 for a wrong bearer; then 500 without `ORIGIN`.                                                                                                                  |
| `/api/resend`                              | Resend            | The webhook, verified with `RESEND_WEBHOOK_SECRET`.                                                                                                                                                                   |
| `/logos/[key]`, `/[slug]/logo`             | everyone          | Logos for screens (immutable) and for email (no-cache).                                                                                                                                                               |
| `/sitemap.xml`, `/robots.txt`              | everyone          | Built on the request's origin.                                                                                                                                                                                        |

## Tests

- **Database.** One in-memory PGlite per worker, migrated from `drizzle/`, emptied before each
  test that asks for it (`src/tests/support/db.ts`).
- **Fixtures** (`src/tests/support/test.ts`): import `test` and destructure what you need:
  `db` (the database behind `db()`), `email` / `sms` (the send doubles), `admin` / `owner`
  (`SessionUser`s). Pure specs use vitest's `it`.
- **One module registry per worker** (`isolate: false`): specs never call `vi.mock`; every swap
  is in `src/tests/support/setup.ts` (`$app/env/private`, `email/send.ts`, `sms/send.ts`). Reach
  a real swapped module with `vi.importActual`. `cloudflare:workers` is aliased to
  `src/tests/support/cloudflare-workers.ts` (an in-memory bucket, `waitUntil` recorded).
- **Configuration:** `setEnv({ NAME: 'value' })` from `src/tests/support/env.ts`; every test starts
  from `.env.test`.
- **Requests:** `asRequest({ user, url, isRemoteRequest }, fn)` from
  `src/tests/support/request.ts` runs `fn` inside Kit's real request store, so
  `getRequestEvent()` (guards, Better Auth's cookies) sees that event. `fakeEvent(init)` builds
  one you keep, to read `event.cookieJar` afterwards.
- **Rows:** the `make*` builders in `src/tests/support/rows.ts`. Add builders there, not per spec.
