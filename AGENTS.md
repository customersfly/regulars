# Agent guidance

CustomersFly is a managed restaurant guest-retention service. Start with [README.md](README.md)
for setup and the documentation map. Update the functional spec with behavior changes and the
in-app handbook (`src/lib/components/admin/handbook/`) when operator steps, owner screens or
sending behavior change. Read the relevant decision before "fixing" something that looks wrong,
and add one when you make a call a future reader would otherwise undo. Keep decisions short and
limited to non-obvious reasons; remove them when those reasons no longer apply. Update this file
and `.env.example` when affected.

## Copy and design

- No em dashes in user-facing copy, fixtures, errors, emails, texts, the handbook or pitch deck.
  Use a full stop, comma, colon or parentheses, or `·` between two labels. Code comments may
  use them.
- No revenue claims. Orders happen on the restaurant's site; we do not see them. Reconcile
  marketing and pitch copy with the handbook.
- No ambient decoration: blurred colour pools, dot grids, grain, pinging dots, marquees, hover lifts
  or scroll reveals. Only the pitch deck uses `reveal`. Printed objects (`signup-preview`,
  `sign-in-art`, the pitch deck) keep literal `oklch()` palettes across themes.
- The lamp rule: `--primary` (amber) fills one control or tile per screen and is never a surface
  that text or other controls sit on. Amber as text is `--primary-ink` only, which is measured
  against the ground and the card. A charcoal block may carry one flat amber disc as decoration,
  never under text. The mark takes `currentColor`: the lamp on charcoal, the ink on light grounds.
- One family, two ends: `font-display` is Rubik 800 with tight tracking for section titles and
  figures; body and card titles are Rubik 400 to 700. No serif anywhere. Tracked caps are only for
  printed objects and table heads, never a kicker above a heading.
- Surfaces: tiles are `bg-card` with `shadow-hard` on the light ground and no shadow in dark.
  No other shadows except a dialog's. Radius comes from `--radius` (10px base): controls and fields
  are `rounded-xl` (14px), tiles `rounded-3xl` (22px), big blocks `rounded-4xl`. Charcoal blocks use
  `cta-charcoal` for their plain button; `cta-inverse` lights its text and counts as the lamp.
- CTAs use `Button` variants `cta` (the lamp) / `cta-inverse` (charcoal, lit text), sizes
  `cta` / `cta-sm`; guest doors use size `guest` in the restaurant's ink, and a second door
  uses variant `guest-outline`.
- Scrolling tab rails use the `rail` action and `rail-fade`; the console's are `admin/tab-rail.svelte`.
  `CONTACT_EMAIL` in `$lib/constants.ts` is the sole address literal.

## Deployments

Production CI deploys the app (`wrangler.jsonc`) and `customersfly-cron` (`workers/cron/`); each
pull request gets a Worker Preview `pr-<number>` whose bindings live in the `previews` block. Keep
`triggers` only in the cron config: the app's entry cannot serve them, and Previews never run
schedules. The cron README owns schedule and invocation details. A new job must join the heartbeat watch ring (`WATCHES` in `job-health.ts`) and answer through `runCronJob` (`cron.ts`).

## Architecture

- **Shared modules:** `dashboard/`, `wall-clock.ts`, `sms.ts`, `monogram.ts`, `guest-name.ts`,
  `redemption.ts`, `redeem-window.ts`, `offer-text.ts`, `guest-links.ts`, `guest-accent.ts`,
  `slugify.ts` and `format.ts` must not import `$lib/server`.
  Use their existing helpers for timezone handling, septet counts, greetings, SMS offer text and
  number formatting.
- **Sending:** campaign fan-out goes through `fan-out.ts`; callers select runs and audiences.
  Each follow-up stage is one record in `STAGES` (`stages.ts`): the campaigns it follows, its
  window, what it needs, its switch and its message. The job's selection, the age-out count and
  the text-switch confirmations are all derived from it; never write a stage's predicate
  elsewhere. The invite's and the review request's windows must not overlap, and the invite
  alone is held to `INVITE_HOURS`. The hourly run and the rewards spend one `Pass` (`pass.ts`).
  Referral rewards are runs of one through the same engine (`referral-rewards.ts`).
  Every campaign send is a leg through `deliver` (`delivery.ts`); callers pick the ledger
  adapter (claim first, retry compare-and-set, record after) and never call a provider or
  settle a `message` row themselves. The ledger lives in `ledger.ts`. Failed rows require admin
  action in `retries.ts`.
- **Messages:** every guest message (the send, the retry, the owner's preview, the demo) is
  composed through `compose` in `messages.ts`, which owns each type's links and both channels;
  nothing else imports a guest template. Guest links (`signupUrl`, `offerUrl`, `reviewUrl`,
  `referralUrl`, `unsubscribeUrl`) are spelled only in `$lib/guest-links`.
- **Email:** use `email/templates/layout.ts` helpers, no template-local `style=` strings; a guest
  template builds through `guestEmail`.
  `paragraph` and `detailRows` accept already-escaped markup. Use `logoUrl(origin, restaurant)`
  with the request origin, never `SITE_URL`.
- **Uploads:** all reads go through `getUpload` in `uploads.ts`. Never read `UPLOADS` directly;
  `UPLOADS_FALLBACK` must not be named elsewhere in app code. Swap or clear a stored file with
  `replaceUpload` / `removeUpload`, which own the store, point, delete order.
- **QR:** `qrSvg` is for screens, `qrPng` for downloads. Do not share their options or add a
  raster library. `signupUrl` and `partnerSignupUrl` are the signup URL builders;
  `qr-files.ts` builds every QR and card download.
- **Campaigns:** owners and admins share `/dashboard/[slug]/campaigns`. Route factories in
  `broadcast-routes.ts` and `automation-routes.ts` authorize every action through `resolve`;
  specs exercise that boundary. Offers belong to campaigns through `offer_template.campaign_id`;
  the writers in `automations.ts` take a restaurant and a type, never a campaign id, and each
  type's rules (set size, switching off, start state) are `AUTOMATION_POLICY`. Retire offers,
  never delete them.
  Text-switch confirmations must name the audience they actually reach, including guests
  already in follow-up windows.
- **Signup:** `/[slug]/vip` parses the form and answers; `enrollment.ts` owns matching, what a
  resubmission may change, attribution (`attributionFor`: a friend's link beats a partner
  code), the welcome offer and its send. The demo's differences are `signupPolicy`, never an
  `isDemo` branch in the flow.
- **Offer page:** `/go/{token}` is the HTTP of `offer-doors.ts`, which owns what opening a link
  does and each door's outcome. Hosted doors are POSTs. The online form has no `use:enhance`
  because its redirect leaves the origin. Anchor server-provided `redeemedAgoMs` to the device
  clock through `$lib/redeem-window`. Render gifts through `giftsToShow`; only `stampClick` and
  `redeemOffer` write `chosen_item_id`, in the same conditional update as engagement.
- **Guest routes:** `/[slug]/vip`, `/go`, `/review`, `/r`, `/unsubscribe`, `/resubscribe` stay chrome-free,
  including errors (`guest/guest-error.svelte`). `restaurant.accent` is a `$lib/guest-accent` key,
  never a free colour.
- **Dashboards:** owner and demo use `results.svelte` and `DashboardStats` from `dashboardStats`;
  the demo's are its counted figures with `withDemoBaseline` laid over. What counts as used
  is `use-rule.ts` (SQL) and `USE_WORDING` (words); parse a redemption column with `modeOf`
  and ask doors with `redeemsOnline` / `redeemsInStore`, never by comparing strings. History providers owe
  `HISTORY_DAYS + 1` days. Charts use shadcn-svelte `chart` over `layerchart`; read
  [decisions](docs/decisions.md#offers-and-presentation) before changing `--chart-*`.
  `sparkline.svelte` is `aria-hidden`, so its tile must state the figure in text.
- **Landing:** preserve `how-it-works`, `results`, `included` section IDs used by navigation.
  `/contact` sends email only and no automatic reply.
- **Admin:** restaurant cards expose Manage, Owner view and Guest signup. The restaurant band is
  second-level navigation; child pages have no back link or repeated restaurant name. The
  handbook has no load. After creation, admin settings edit provisioning facts only; owner
  fields are edited through Owner view.
- **Restaurant form:** one form with `hidden` steps, never `{#if}` (preserve file inputs).
  Back/Continue/Create are `type="button"`: find the first `:invalid` field, open its step,
  `await tick()`, then `reportValidity()`.
- **Dialogs:** submit buttons belong to a form inside portalled `AlertDialog.Content`.
  Close a submitting `Action` from the `enhance` callback. Switch markup never branches on state.
- **Seed:** development only, plain Node with erasable TypeScript. Replacing `bella-vista-kitchen`
  requires its `seed-fixture` marker with no override; a database holding other restaurants is
  refused unless `SEED_FORCE=1`.

## Tests and tooling

- `npm test` runs once; `npm run test:unit` watches. Both deploy workflows run tests.
- No network, secrets or external database. DB specs use in-process PGlite migrated from
  `drizzle/`, mocked providers and `.env.test`. Specs live beside their modules.
- The `server` Vitest project uses `isolate: false`: specs must never call
  `vi.mock` / `doMock` / `unmock` / `doUnmock`. Define mocks in `src/tests/support/`.
  Specs using `vi.resetModules()` belong in `src/tests/isolated.ts`.
- Opt into DB tests with `beforeEach(resetDb)`. Use `resetProviders()`, not `vi.clearAllMocks()`,
  and `setEnv`, not `vi.stubEnv`. PGlite races must be written as explicit interleavings.
- Build rows, requests, rate-limit states and pacing with the helpers in `src/tests/support/`
  before writing a per-spec one. A spec that reaches an outside API (Places, the provider
  adapters) intercepts it with `msw.ts`.
- `meta.spec.ts` guards architecture; `handbook/sections.spec.ts` checks handbook anchors and links.
- IMPORTANT: Use the **svelte-code-writer** and **svelte-core-bestpractices** skills for writing Svelte / SvelteKit code and the **shadcn-svelte** skill for UI
  components and design. Do not guess fast-moving APIs.

## Git

- No AI attribution, generated-by lines or co-author trailers. Use change-based branches
  (`feat/…`, `fix/…`, `docs/…`), never agent-name prefixes.
- Use concise conventional commits. Non-trivial changes require a branch and PR; never push
  directly to `main`. Keep the PR description aligned with the final change set.
