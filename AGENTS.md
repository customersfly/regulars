# AGENTS.md

CustomersFly is a managed restaurant guest-retention service. Start with [README.md](README.md)
for setup and the documentation map. Update the functional spec with behavior changes and the
in-app handbook (`src/lib/components/admin/handbook/`) when operator steps, owner screens or
sending behavior change. Read the relevant decision before "fixing" something that looks wrong,
and add one when you make a call a future reader would otherwise undo. Keep decisions short and
limited to non-obvious reasons; remove them when those reasons no longer apply. Update this file
and `.env.example` when affected; a new variable is also declared in `src/env.ts`, the one list
`$app/env/private` serves.

## Skills

- Use the **svelte-code-writer** and **svelte-core-bestpractices** skills whenever you write or edit Svelte code.
- Use the **shadcn-svelte** skill whenever you add or change UI. The component source lives in `src/lib/components/ui` and is ours to change: add components with the CLI as needed and edit existing ones freely.
- If a skill is missing, say so in your reply and ask the user to install it.

## Copy and design

The practice landing (`/`, in `components/practice/`) is the exception to the look below: light
blue fills and tints with navy ink (`.practice` in `layout.css`, which the site layout sets on
the pages `isPractice` names), Rubik 600 headings (`font-heading`), pill buttons, ruled lists and
a timeline rather than boxes, and drawings of one sample practice (`practice/sample.ts`) filled
with what its site, profile and report would really say. Blue is a fill there and `--primary-ink`
the only blue text. Keep it free of the stock shapes of a template page: no chip or kicker above
a heading, no icon tiles, no row of equal cards, no numbered section labels, no gradient, glow,
blur or soft shadow, no grey bars or shapes standing in for content. Text there uses the token
pairs `layout.spec.ts` measures (no opacity-tinted text), and its copy follows the copy rules
below. The contact page its buttons open keeps that palette, header and footer and is otherwise
the shared `/contact`. Every other page, `/restaurants` included, follows the rest of this
section.

- No em dashes in user-facing copy, fixtures, errors, emails, texts, the handbook or pitch deck.
  Use a full stop, comma, colon or parentheses, or `·` between two labels. Code comments may
  use them.
- No ambient decoration: blurred colour pools, dot grids, grain, pinging dots, marquees, hover lifts
  or scroll reveals. Only the pitch deck uses `reveal`. Printed objects (`signup-preview`,
  `sign-in-art`, the pitch deck) keep literal `oklch()` palettes across themes.
- Amber is the brand's light. A screen has one main amber call to action; amber accents (discs
  on charcoal blocks, status dots, the current step, progress bars, a lit tile, the 404's disc) are
  part of the character and stay. Text on amber is the charcoal foreground; amber as text is
  `--primary-ink` only. The site header and phone menu show the wordmark as a charcoal pill (the
  favicon's charcoal, the plane in the lamp, cream type) in both modes; on the practice pages the
  same tokens make it navy with the plane in light blue. Elsewhere the mark takes
  `currentColor`: the lamp on charcoal, the ink on light grounds.
- Simplify UI, not design: cut controls and information that repeat or serve no one, but keep the
  look, decoration, icons and tone. Compare with the current screen before restyling one.
- One family, two ends: `font-display` is Rubik 800 with tight tracking for section titles and
  figures; body and card titles are Rubik 400 to 700. No serif anywhere. Tracked caps are only for
  printed objects and table heads, never a kicker above a heading.
- Surfaces: tiles are `bg-card` with `shadow-hard` on the light ground and no shadow in dark.
  No other shadows except a dialog's. Radius comes from `--radius` (10px base): controls and fields
  are `rounded-xl` (14px), tiles `rounded-3xl` (22px), big blocks `rounded-4xl`. Charcoal blocks use
  `cta-charcoal` for their plain button; `cta-inverse` lights its text and counts as the lamp.
- Build from the shared components, which carry the house style; pass layout classes only.
  `Button` variants: `cta` (the lamp), `cta-inverse` (charcoal, lit text), `cta-charcoal`,
  `cta-outline`; sizes `cta` / `cta-sm`. Guest doors use size `guest` in the restaurant's ink,
  with `guest-outline` for a second door and `guest-inverse` / `guest-inverse-outline` on a filled
  ticket. `Badge` is the one status chip. `Card`, `Dialog`, `AlertDialog`, `Alert`, `Empty`,
  `Table` and `Switch size="lg"` need no styling classes.
- Type sizes come from the scale: `text-caption` (13px) and `text-small` (15px) fill the gaps
  Tailwind leaves; no `text-[13px]`. `Card.Title` is a heading (`level`, default 2) with the house
  tile title built in.
- Accessibility is WCAG 2.2 AA, measured: `layout.spec.ts` and `guest-accent.spec.ts` compute the
  token and ink contrast (text 4.5:1; field edges, the focus ring and chart marks 3:1). The focus
  ring is the base layer's `:focus-visible` outline in `--ring`; components add none of their own
  (`focus-ring-within` for a stretched link or a hidden input). A `Field` wires its description
  and error to its control; errors carry an icon and never turn the label red. `Alert` takes
  `role="status"` for a standing notice.
- Copy is specific, plain and warm, in sentence case, without exclamation marks or the stock words
  `meta.spec.ts` lists ("seamless", "unlock", "elevate", "Something went wrong"...). A button says
  what happens ("Send the message"), an error what to do next.
- Section rails are `tab-rail.svelte` (the `rail` action and `rail-fade`).
  `CONTACT_EMAIL` in `#lib/constants.ts` is the only email literal. The site shows the town, "Belmont, Massachusetts", never the street address (`COMPANY_ADDRESS` is for email footers).

## Deployments

Production CI deploys the app (`wrangler.jsonc`) and `customersfly-cron` (`workers/cron/`); each
pull request gets a Worker Preview `pr-<number>` whose bindings live in the `previews` block. CI
sets `SEND_ONLY_TO` on every preview, so one emails `@customersfly.com` and nobody else. Keep
`triggers` only in the cron config. The cron README owns schedules. A new job joins the watch ring
(`WATCHES`) and answers through `runCronJob`, both in `jobs.ts`.

## Architecture

[docs/architecture.md](docs/architecture.md) maps the modules; these are the rules that keep it true.

- **Access:** every `/admin` and `/dashboard` page, action and endpoint passes `authorize` in the
  hook, keyed on `event.route.id` read through `routePattern` (a layout group's name never decides
  anything), and reads the route's restaurant with `restaurantOf(event)`.
  The hook skips remote calls, so a remote function is built with a guard from `access.ts` that
  runs before its handler: `ownerForm` under `/dashboard/[slug]`, `adminForm` under
  `/admin/restaurants/[id]`, `adminCommand` for a command; the handler gets the restaurant as its
  first argument. Only the contact form uses Kit's bare `form` (`meta.spec.ts` lists it). Never
  look a restaurant up from the URL or trust an id from a form.
- **Remote functions:** reads stay in `load`. The writes on the owner and admin surfaces and the
  contact form are remote `form`s in a `*.remote.ts` beside the page, one per former action; the
  Places lookups are remote `command`s, never `query`s (see the decision). A valibot schema
  declares the field shapes, the existing validators keep the rules and messages, and a refusal is
  `invalid(...)`: on its field through `issue`, or as a plain string `formIssue` reads. A form on
  a restaurant page is keyed with `.for(restaurant.id)`. A switch posts the state asked for
  (`wanted` in `validation.ts`), never a flip. Guest routes, the login page and the two
  provisioning forms (`restaurant-fields.svelte`) keep form actions. No other file may carry a
  `remote` segment in its name.
- **Shared modules** in `src/lib` (not `server/`) run in the browser and never import
  `#lib/server`; a `*.remote.ts` is the exception, since Kit swaps it for a stub in the browser.
  Use their helpers for time zones, septet counts, greetings, SMS offer text,
  number formatting and guest links (`signupUrl`, `offerUrl`, `reviewUrl`, `referralUrl`,
  `unsubscribeUrl` are spelled only in `#lib/guest-links`). Imports use the `#lib` subpath alias
  with the file extension (`#lib/x.js`, `#lib/components/ui/button/index.js`, `#lib/y.svelte`).
- **Sending:** every guest message is composed through `compose` in `messages.ts` and every send
  is a leg through `deliver` in `delivery.ts`, which alone writes `message` rows and calls the
  providers. Claim before the provider call; release only on a definite throttle; failed rows wait
  for an admin retry. A follow-up stage is one record in `STAGES`: its selection, age-out count
  and text-switch confirmation all derive from it. The invite and the review request windows
  must not overlap.
- **Email:** build guest mail through `guestEmail` with the `email/templates/layout.ts` helpers,
  no template-local `style=`. `paragraph` and `detailRows` take escaped markup. Logos load from
  `logoUrl(origin, restaurant)` on the request origin.
- **Offers:** retire, never delete. The guest's first use writes `chosen_item_id` and the door's
  stamp in one conditional update. Doors are POSTs; the online door is a native form because its
  redirect leaves the origin; the call door is a form that dials from inside its tap, and
  a call is also a click. Anchor server-provided `redeemedAgoMs` through `#lib/redeem-window`.
- **Signup:** `enrollment.ts` owns matching, resubmission, attribution (a friend's link beats a
  partner code, written on insert only) and the welcome. The demo's differences are
  `signupPolicy`, never an `isDemo` branch.
- **Uploads:** read through `getUpload`; swap or clear with `replaceUpload` / `removeUpload`.
  The R2 bindings come from `cloudflare:workers`, read only in `uploads.ts`; `UPLOADS_FALLBACK`
  is named only there, in `app.d.ts` and in the suite's stand-in. `qrSvg` for screens, `qrPng`
  for downloads, no raster library.
- **Guest routes** (`/[slug]/vip`, `/go`, `/review`, `/r`, `/unsubscribe`, `/resubscribe`) stay
  chrome-free, errors included (`guest/guest-error.svelte`). Their pages sit in the `(guest)`
  layout group and every page that wears the header in `(site)`; the root layout holds only what
  both need, so a guest page downloads no site chrome (see the decision). `restaurant.accent` is
  a `#lib/guest-accent` key, never a free colour.
- **Dashboards:** owner and demo share `results.svelte`; "used" is `use-rule.ts` in SQL and
  `USE_WORDING` in words, parsed with `redeemsOnline` / `redeemsInStore`. Charts use the shadcn
  `chart` over layerchart; read decisions before changing `--chart-*`. `sparkline.svelte` is
  `aria-hidden`, so its tile states the figure in text.
- **Admin:** restaurant cards expose Manage, Owner view and Guest signup; after creation, admin
  settings edit provisioning facts only and owner fields go through Owner view. The new-restaurant
  form is one `novalidate` form with a `hidden` fieldset per step (file inputs survive): Continue
  checks its step, Create checks all three and steps back to the first problem with `flushSync`;
  errors show beside each field and in a focused summary, and a refused signup URL returns to step 1.
- **Landing:** `/` is the practice landing (`components/practice/`) and `/restaurants` the
  restaurant one (`components/landing/`). `landing/sections.ts` names each page's section ids for
  the header, phone menu and footer (`meta.spec.ts` checks each id is in its page's components).
  The practice page offers a website, a Google profile and listings kept current, and a monthly
  report, with `/contact` as its one call to action (`PRACTICE_LANDING.contact`, whose
  `?for=practice` keeps the practice chrome on that page): no prices, no inquiry follow-up,
  patient messaging or recall, no legal or compliance claims. `/contact` serves both audiences
  and sends email only, with no automatic reply. Google Analytics is rendered by the root layout
  into the document of the two landing pages, `/contact` and `/demo` only, never in `app.html`
  (see the decision).
- **Seed:** development only, plain Node. Replacing `bella-vista-kitchen` requires its
  `seed-fixture` marker; a database with other restaurants is refused unless `SEED_FORCE=1`.

## Tests

- `npm test` runs once; `npm run test:unit` watches. Both deploy workflows run tests.
- No network, secrets or external database. DB specs use in-process PGlite migrated from
  `drizzle/`, mocked providers and `.env.test`. Specs live beside their modules.
- The suite runs with `isolate: false` (one module registry per worker): specs never call
  `vi.mock` / `doMock` / `unmock` / `doUnmock` / `resetModules` / `hoisted`. Every module swap is
  in `src/tests/support/setup.ts`; an adapter spec reaches the real module with `vi.importActual`.
  `cloudflare:workers` is aliased to `src/tests/support/cloudflare-workers.ts`, empty before every
  test: bind a bucket with `bindUploads` (`r2.ts`).
- A database spec imports `test` from `src/tests/support/test` and destructures what it needs:
  `db` (emptied, providers reset), `email` / `sms` (the spies), `admin` / `owner`; the seed
  builders refuse a test that did not ask for `db`. Pure specs keep vitest's `it`. Use
  `setEnv`, not `vi.stubEnv`. PGlite races are explicit interleavings. Tables (`test.for`,
  `it.each`) keep one row per branch; exact copy is asserted only where the wording is the
  contract (STOP notice, unsubscribe footer, escaping).
- Build rows, scenes, requests and rate-limit states with the helpers in `src/tests/support/`
  before writing a per-spec one. Route specs build events with `routeEvent` (which authorizes
  them exactly as the hook does) and read outcomes with `settle`; a remote function runs through
  `remote(fn, input, { user, params })` against the `$app/server` double in `app-server.ts` and
  settles as `data`, `invalid`, `redirect` or `error`. Test behaviour at the route,
  action, job or rendered-message level rather than private helpers. A spec that reaches an
  outside API (Places, the provider adapters) intercepts it with `msw.ts`. Tests never sleep:
  the pacer's gap is instant, and `virtuallyPaced` moves a faked clock for deadline tests.
- `meta.spec.ts` guards architecture; `handbook/sections.spec.ts` checks handbook anchors, links
  and the journey figure's timings against `STAGES`.

## Git Commits & PRs

- No AI attribution anywhere, even if your tool adds it by default: no credit trailers or
  "Generated with" lines, no tool-named branches, nothing about the tool in PRs. Check before each
  commit and PR.
- Write concise Conventional Commits messages and name branches after the change.
- Every change goes on a feature branch with a PR. Never push directly to `main`.
- After pushing more commits to an open PR, update its description to cover the full change set.
