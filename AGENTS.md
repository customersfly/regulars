# AGENTS.md

Guidance for AI coding agents working in this repository.

## Project

CustomersFly helps independent restaurants turn first-time guests into repeat customers: a guest
scans a QR code, signs up, gets a welcome offer by email and text, and the restaurant sees what came
of it. The tech stack is in `README.md`.

Docs live in `docs/`:

- `product-spec.md`: the problem, vision and delivery model.
- `functional-spec.md`: what the system does. Update it in the same commit as a behaviour change.
- `decisions.md`: why non-obvious things are the way they are. Read the relevant entry before
  "fixing" something that looks wrong, and add a short entry when you make a call a future reader
  would otherwise undo. Keep entries short; delete ones whose reason no longer holds.
- `provisioning.md`: the runbook for putting a real restaurant on the system.

The admin handbook at `src/lib/components/admin/handbook/` is the operator's manual inside the app.
Nothing type-checks its sentences, so a change to what an admin does, what an owner sees, or what
the schedules send updates it in the same commit. `sections.spec.ts` checks its rail and links.

## Deployables

Two Cloudflare Workers, both deployed by `.github/workflows/deploy-production.yml`:

- `customersfly`: the app, built by the SvelteKit adapter, config in `wrangler.jsonc`.
- `customersfly-cron`: three schedules in `workers/cron/`, each POSTing to an `/api/cron/*`
  endpoint: the message sequence hourly at `:07`, birthdays hourly at `:37`, broadcasts every
  minute. Keep `triggers` in the cron Worker's own config, never the root one (it is inheritable
  and would attach to previews). Previews deploy the app only.

Each job writes a heartbeat to `job_run` and checks another (`WATCHES` in `job-health.ts`). The
every-minute drain keeps the Neon compute awake, which is why the project is on a paid plan. See
`docs/decisions.md`, "Platform".

## Conventions

- **No em dashes in anything a user reads**: page copy, labels, email bodies, texts, `fail()`
  messages, the handbook, the pitch deck, seeded fixtures. Use a full stop, comma, colon or
  parentheses, or `·` between two labels. Code comments may use them.
- **No revenue claims anywhere.** The order is placed on the restaurant's own site; we never see it.
  Marketing copy and the pitch deck are reconciled against the handbook, which is the newest
  description of what the product does.
- **No ambient decoration**: no blurred colour pools, dot grids, pinging dots, marquees, hover lifts
  or scroll reveals (the `reveal` action is the pitch deck's alone). The brand is its paper objects:
  table card, dockets, gift ticket. Pictures (`table-card`, `signup-preview`, `sign-in-art`, the
  deck) are pinned to their own palette in both themes with literal `oklch()` values.
- **Type does the labelling.** No tracked-caps kicker above a heading; tracked caps only on printed
  objects, sequence markers and table heads. Section titles are the display serif; card titles are
  sans.
- Calls to action use `Button` with `variant="cta"` / `cta-inverse` and size `cta` / `cta-sm`;
  guest-page doors are `size="guest"`.
- Horizontally scrolling tab rails take the `rail` action and the `rail-fade` utility.
- `CONTACT_EMAIL` in `$lib/constants.ts` is the one literal for our address.

## Git

- No AI attribution anywhere: no `Co-Authored-By` trailers, "Generated with" lines, or
  `claude/`-style branch prefixes. Name branches after the change (`feat/…`, `fix/…`).
- Conventional, concise commit messages describing the change.
- Non-trivial changes go on a branch with a PR; never push to `main` directly. Update the PR
  description if the change set grows after it opens.
- Update this file, the docs and `.env.example` in the same commit as the change that affects them.

## Architecture rules

**Shared framework-free modules** in `src/lib/` must not import `$lib/server` (a `meta.spec.ts`
guard fails the suite): `dashboard/` (buckets, ranges, the `DashboardStats` contract),
`wall-clock.ts` (the one place a timezone is handed to Intl), `sms.ts` (the one septet counter),
`monogram.ts`, `guest-name.ts` (`firstName`, how a guest is greeted), `redemption.ts`,
`redeem-window.ts`, `offer-text.ts` (`smsOfferText`, the one text rendering of an offer set).

**Sending.** Anything that fans a campaign out goes through `src/lib/server/fan-out.ts`; do not write
a third loop beside `broadcast-drain.ts` and `birthdays.ts`. Run selection stays with each caller.
The hourly sequence in `sequence.ts` sends the reminder and review request off `unengaged()` /
`engagedAt()` in `sending.ts`; `STAGE_CAMPAIGN_TYPES` says which campaigns each stage follows.
Every send claims its ledger row before calling the provider. A `failed` row is never retried
automatically; that is the admin's worklist in `retries.ts`.

**Email templates** are built from the helpers in `email/templates/layout.ts`; a template carries no
`style=` strings of its own. `paragraph` and `detailRows` take already-escaped markup. The logo URL
is `logoUrl(origin, restaurant)`, on the request origin, never `SITE_URL`.

**Uploads.** Every read of an uploaded object goes through `getUpload` in `uploads.ts`; never
`platform.env.UPLOADS.get` directly. `UPLOADS_FALLBACK` is named nowhere else.

**QR codes.** `qr.ts` (`qrSvg`) is the on-screen renderer, `qr-png.ts` (`qrPng`) the download. Do
not share options between them or add a raster library. `partnerSignupUrl` in `partners.ts` is the
one spelling of a partner's URL.

**Campaigns** live at one URL, `/dashboard/[slug]/campaigns`, for owners and admins alike. The
routes are wiring; `broadcast-routes.ts` and `automation-routes.ts` are factories whose `resolve`
argument is the whole authorization in front of every action, and the specs drive actions through
it. An automation owns an ordered set of offers through `offer_template.campaign_id`; the writers
are in `offers.ts`, scoped by restaurant and campaign. Offers are retired, never deleted. Each text
switch's confirmation dialog states the audience that switch actually reaches (the follow-up stages
reach guests already inside their windows on the next hourly pass).

**The offer page** `/go/{token}`: doors are POSTs, the online form has no `use:enhance` (its
redirect leaves the origin), the server sends `redeemedAgoMs` as an age and the page anchors it to
the device clock via `$lib/redeem-window`. Every surface that renders an offer's gifts goes through
`giftsToShow`. Only `stampClick` and `redeemOffer` write `offer.chosen_item_id`, each in one
conditional UPDATE.

**Guest routes** (`/[slug]/vip`, `/go`, `/review`, `/unsubscribe`, `/resubscribe`) are chrome-free
and stay so when they fail: they render `guest/guest-error.svelte`, never the app error page. They
are printed in `restaurant.accent`, a key into `$lib/guest-accent`; never store a free colour.

**Dashboards.** The owner dashboard and `/demo/dashboard` render the same `results.svelte` from the
same `DashboardStats`. Anything filling a `DashboardHistory` owes `HISTORY_DAYS + 1` days. Charts are
shadcn-svelte `chart` over `layerchart`; read `docs/decisions.md`, "Presentation" before touching
`--chart-*`. `sparkline.svelte` is `aria-hidden`, so the tile must state the figure in text.

**Landing page.** Section ids `how-it-works`, `results` and `included` are what the header's
scroll-spy and the footer link to. `/contact` is email-only and mails nobody back.

**Admin console.** `/admin` is a console: each restaurant card carries Manage, Owner view and Guest
signup, labelled by whose screen each is. The restaurant band under `/admin/restaurants/[id]/` is the
second level of navigation; sub-pages carry no back link and no restaurant name. The handbook has
no load and must not gain one. After creation the admin settings page edits provisioning facts
only; the welcome offers, ordering site, reply-to and logo are the owner's, reached through Owner
view.

**The restaurant form** (`restaurant-fields.svelte`, sections in `restaurant-form-sections.ts`) is
one `<form>` on the create page with hidden steps (`hidden`, never `{#if}`, so a file input
survives), and Back/Continue/Create are `type="button"` that find the first `:invalid` field, open
its step, `await tick()`, then `reportValidity()`.

**Dialogs.** A submit button belongs to a form inside `AlertDialog.Content` (it is portalled), an
`Action` with `type="submit"` must be closed from the `enhance` callback, and a switch never
branches its markup on state.

**Seeding.** `npm run db:seed` is dev only. It wipes and rebuilds `bella-vista-kitchen`, refuses to
delete a restaurant without its `seed-fixture` marker campaign (no override), and refuses to run on a
database holding other restaurants unless `SEED_FORCE=1`. Plain Node with erasable TypeScript only.

## Tests

- `npm test` runs everything once; `npm run test:unit` watches. Both deploy workflows run it.
- No secrets, network or database: DB-backed specs run on in-process PGlite migrated from
  `drizzle/`, providers are mocked, values come from `.env.test`.
- Harness in `src/tests/support/`: `db.ts` (`resetDb`), `seed.ts` (row builders), `providers.ts`
  (`resetProviders`), `env.ts` (`setEnv`), `server-mocks.ts`. Specs live beside their module.
- Two vitest projects. `server` runs with `isolate: false` and a shared module registry, so **specs
  never call `vi.mock`/`doMock`/`unmock`/`doUnmock`**; mocks live once in the support files.
  `isolated` runs the few specs listed in `src/tests/isolated.ts` that call `vi.resetModules()`.
  `meta.spec.ts` enforces both.
- Opt into the database with `beforeEach(resetDb)`. Use `resetProviders()` rather than
  `vi.clearAllMocks()`, and `setEnv` rather than `vi.stubEnv`.
- PGlite is single-connection, so write a race out as its interleaving and say so.

## Tooling

Use the Svelte MCP server for Svelte 5 / SvelteKit docs and the shadcn-svelte skills for UI
components. Check current docs rather than guessing at fast-moving APIs.
