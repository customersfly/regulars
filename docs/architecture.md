# Architecture

How regulars is put together: where each concern lives, the signatures other modules call, and
the rules that keep the map true. Modules marked _planned_ do not exist yet; use the names given
so the pieces meet.

## Runtime

- **SvelteKit 3** on **Cloudflare Workers** (`@sveltejs/adapter-cloudflare`), files in **R2**.
- **Postgres** through `pg` (node-postgres) and **Drizzle ORM 1.0**, core query builder and `sql`
  templates only (no relational queries). Production may bind **Hyperdrive**.
- **Better Auth** for sessions; sign-in is an emailed six-digit code, no public sign-up.
- **Resend** (SDK) for email, **Twilio** (plain `fetch` to a Messaging Service) for SMS.
- **valibot** for every schema: env variables, remote functions, forms.

`npm run dev` needs no accounts: with no `DATABASE_URL` it runs on a PGlite file under `.data/`,
migrated and seeded on first start, and prints email (sign-in codes included) to the terminal.

## Request lifecycle

1. `src/hooks.server.ts`
   - `init` (dev only, no `DATABASE_URL`): opens the PGlite file through `openDevDatabase()` and
     hands it to `useDatabase()`. Guarded by `import.meta.env.DEV`, which Vite replaces before
     chunking, so a build contains no PGlite at all.
   - `handle`: `/api/auth/*` goes to Better Auth's handler; every other request gets
     `locals.user` from the session cookie (a request without the cookie never touches the
     database). Each response passes through `closeAfter`, which ends the request's Postgres
     client once the body has streamed.
2. Every load, endpoint and remote function calls a guard from `guards.ts` itself. The hook
   authorizes nothing.
3. `src/routes/+layout.server.ts` returns `{ user: { id, email, name, role } | null }` to every
   page.

## Modules

### Configuration

| File                          | Owns                                                                                                                                                                                |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/env.ts`                  | Every environment variable (`defineEnvVars`), all optional, read as `''` when unset. Code imports them from `$app/env/private`. A new variable is added here and in `.env.example`. |
| `src/lib/brand.ts`            | The operator's identity: `brand.name`, `tagline`, `contactEmail`, `postalAddress`, `town`, `repoUrl`. Nothing else spells these out.                                                |
| `src/cloudflare-workers.d.ts` | Types for `cloudflare:workers`: `env.UPLOADS`, optional `env.HYPERDRIVE`. Add `SENDS` (the queue) here when it lands.                                                               |
| `wrangler.jsonc`              | The Worker: R2 `UPLOADS`, optional Hyperdrive. No cron triggers (they live in `workers/jobs/`).                                                                                     |

Bindings are read from `cloudflare:workers` in one module each: `UPLOADS` in `uploads.ts`,
`HYPERDRIVE` in `db/index.ts`, `SENDS` in the planned queue module.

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
- Raw results differ by driver. Read raw SQL with `db().execute<Row>(sql\`...\`, 'objects')`,
which returns `Row[]` on both.
- `HYPERDRIVE.connectionString` wins over `DATABASE_URL`. Neither set (outside dev): the first
  `db()` throws "No database configured".

| File             | Owns                                                                                                                                                                                                                                                                                                     |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schema.ts`      | Every table, its locks (unique indexes) and CHECKs, the value unions (`Redemption`, `CampaignType`, `CampaignStatus`, `Channels`, `Channel`, `RunStatus`, `MessageKind`, `MessageStatus`) and row types (`Restaurant`, `Customer`, `Campaign`, `Offer`, `Message`, `User`). Re-exports `auth.schema.ts`. |
| `auth.schema.ts` | Better Auth's tables (`user` with `role`, `session`, `account`, `verification`). Generated by `npm run auth:schema`; never edit by hand.                                                                                                                                                                 |
| `dev.ts`         | `openDevDatabase(dataDir = '.data/pglite'): Promise<Db>`: open, migrate, seed once. Dev and `db:seed` only.                                                                                                                                                                                              |
| `seed.ts`        | `seed(db: Db): Promise<boolean>`: the development data, written only into a database with no users. Plain Node can run it.                                                                                                                                                                               |
| `drizzle/`       | One baseline migration. `npm run db:generate` adds the next; CI fails on drift.                                                                                                                                                                                                                          |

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
- `campaign_run.local_date` (a date) replaces the old free-text run key.
- `message.kind` names the send (`welcome`, `birthday`, `broadcast`, ...); there is no retry
  counter. "Send again" moves a `failed` row back to `pending` with one conditional UPDATE
  (`where status = 'failed'`) and sends it through `deliver`.

### Access

```ts
// src/lib/server/auth.ts
interface SessionUser { id: string; email: string; name: string; role: 'admin' | null }
const CODE_EXPIRY_SECONDS = 600;
function auth(): Auth; // Better Auth for the current database
function sessionUser(headers: Headers): Promise<SessionUser | null>;
function requestSignInCode(email: string, ip: string): Promise<'sent' | 'limited'>;
function verifySignInCode(email: string, code: string): Promise<SessionUser | null>; // sets the cookie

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

// src/lib/auth-client.ts (browser)
function signOut(): Promise<void>;
```

- Signed out: a page request redirects to `/login?next=<path>`; a remote call gets 401. A
  signed-in user without access to a restaurant gets 404, the same as a restaurant that does not
  exist.
- The slug or id a guard receives is a validated argument of the remote function or load, never
  read from the calling page's params.
- Roles: `user.role` is `'admin'` or null. Owners are `restaurant_member` rows.
- Codes go only through `requestSignInCode` and `verifySignInCode`, behind rate limits (10 an
  hour per IP, 5 per address, 500 a day overall). The email-OTP plugin's HTTP endpoints are
  switched off, an unknown address is sent nothing and answers the same, and codes are stored
  hashed and work once.
- _Planned:_ `src/routes/login/` (two-step form, `safeNext` on `?next=`).

### Limits: `src/lib/server/rate-limit.ts`

```ts
function consumeRateLimit(key: string, limit: number, windowSeconds: number): Promise<boolean>;
```

One fixed-window counter per key in `rate_limit`, one upsert per call, no refunds. Namespace keys
by purpose: `signin:ip:…`, `signup:…`, `broadcast:day:…`, `sms:day:…`.

### Files: `src/lib/server/uploads.ts`

```ts
function getUpload(key: string, options?: ReadOptions): Promise<StoredUpload | null>;
function uploadResponse(object: StoredUpload, headers?: Record<string, string>): Response; // nosniff
function replaceUpload(
	upload: Upload,
	point: () => Promise<unknown>,
	oldKey: string | null
): Promise<'store' | 'point' | null>; // the failed step, or null
function removeUpload(key: string, clear: () => Promise<unknown>): Promise<boolean>;
```

Store, then point the row, then delete the old object: a failure can orphan an object but never
leave a row naming a missing one. `npm run dev` gets a local R2 bucket from the adapter's
emulation (persisted under `.wrangler/`); there is no fallback binding.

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
function sendEmail(email: Email): Promise<EmailOutcome>; // never throws
function isEmailConfigured(): boolean;

// src/lib/server/sms/send.ts
type SmsOutcome =
	| { status: 'sent'; id }
	| { status: 'throttled'; error }
	| { status: 'opted-out'; error } /* Twilio 21610 */
	| { status: 'unconfigured' }
	| { status: 'failed'; error };
function sendSms(to: string, body: string): Promise<SmsOutcome>; // never throws
function isSmsConfigured(): boolean;

// src/lib/server/email/sign-in-code.ts
function signInCodeEmail(to: string, code: string, expiresMinutes: number): Email;
```

These are the only two modules that call a provider. Unconfigured, they call nothing, return
`unconfigured`, and in dev print the message to the terminal.

_Planned_, with these names:

- `src/lib/server/messages.ts`: `compose(...)`, every guest message's text in one place.
- `src/lib/server/delivery.ts`: `deliver(...)`, the only writer of `message` rows. Claim a
  `pending` row (the unique index) and commit before the provider call; release on a definite
  throttle or `unconfigured`; a timeout settles `failed`; 21610 opts the guest out and settles
  `skipped`.
- `src/lib/server/email/templates/`: guest mail layout (`color-scheme: light`, why they got it,
  unsubscribe link and `List-Unsubscribe` header, postal address from the restaurant or `brand`).
- `src/routes/api/resend/+server.ts`: webhook verified with `resend.webhooks.verify`.

### Jobs (_planned_)

- `workers/jobs/`: a second small Worker with the cron triggers (shipped as `[]`) and the queue
  consumer. It calls `/api/jobs/*` with `Authorization: Bearer ${JOBS_SECRET}`.
- `src/routes/api/jobs/*`: the hourly follow-ups (and due scheduled campaigns and stale claims),
  and one broadcast batch per call. Each run writes its `job_run` row (`last_started_at`,
  `last_succeeded_at`, `last_error`), shown on `/admin`.

### Routes

| Path                | Who               | Notes                                                                                                                                                                                                                                 |
| ------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `(site)/`           | everyone          | Landing page, contact, `/demo`, the handbook. Wears the site header.                                                                                                                                                                  |
| `(guest)/`          | guests            | `/[slug]/vip`, `/go/[token]`, `/r/[code]`, `/unsubscribe`, `/resubscribe`. No site chrome, works without JavaScript: reads in `+page.server.ts`, writes with remote `form`s (or a form action where an off-origin redirect needs it). |
| `/admin`            | admins            | `requireAdmin()` / `requireRestaurantById(id)`.                                                                                                                                                                                       |
| `/dashboard/[slug]` | owners and admins | `requireRestaurant(slug)`.                                                                                                                                                                                                            |
| `/api/auth/*`       | Better Auth       | Sessions and sign-out only.                                                                                                                                                                                                           |

Reads on the signed-in surfaces are remote `query`s, writes are remote `form`s, `command` only
where there is no form. A `*.remote.ts` file is a thin wrapper (guard, validate, call a plain
function under `src/lib/server/`, return); tests target the plain function.

## Tests

`npm test` runs vitest once; `npm run test:watch` watches. No network, no secrets, no external
database.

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
- **Requests:** `asRequest({ user, url, isRemoteRequest, params, body }, fn)` from
  `src/tests/support/request.ts` runs `fn` inside Kit's real request store, so
  `getRequestEvent()` (guards, Better Auth's cookies) sees that event. `fakeEvent(init)` builds
  one you keep, to read `event.cookieJar` afterwards.
- **Rows:** `makeUser`, `makeRestaurant`, `makeMember`, `makeCustomer` in
  `src/tests/support/rows.ts`. Add builders there, not per spec.
- Specs live beside their modules (`guards.spec.ts` next to `guards.ts`).
