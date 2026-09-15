# AGENTS.md

Guidance for AI coding agents working in this repository.

## Project Overview

CustomersFly is a customer-retention system designed to help independent restaurants turn first-time guests into repeat customers.

customersfly.com is a full-stack web app built with the tech stack as described in the README.md file.

## Deployables

The repo ships **two** Cloudflare Workers, so the root `wrangler.jsonc` is not the whole picture:

- **`customersfly`** — the app. Built by the SvelteKit adapter; config in `wrangler.jsonc`.
- **`customersfly-cron`** — the schedules, and nothing else. Three of them, dispatched on
  `controller.cron` to three endpoints: the automated message sequence hourly at `:07`, the
  birthday automation hourly at `:37` (hourly is what lets one job serve every timezone), and
  broadcast runs every minute. Config and source in `workers/cron/`. It exists because the adapter
  regenerates the app's Worker entry on every build and cannot add a `scheduled` export (see
  `docs/decisions.md`, "The schedule is a separate Worker").

Both deploy from `.github/workflows/deploy-production.yml`. Previews deploy only the app —
deliberately, so no live schedule ever points at a preview database. Note `triggers` is an
inheritable wrangler key: keep the cron in the cron Worker's own config, never the root one.

Each schedule records a heartbeat in `job_run` and checks _another_ for staleness, since a job
cannot notice its own silence. With three jobs that is a ring — `WATCHES` in
`src/lib/server/job-health.ts`, which is data precisely so a fourth job cannot be added without
saying where it goes; the admin dashboard checks all of them and is the trigger when every schedule
is down together. Alerts are gated on the production origin, so previews never mail. See
`docs/decisions.md`, "A job proves it is alive by writing a row" before changing the thresholds or
adding a schedule.

The every-minute drain also means the production Neon compute **never suspends** — it runs 24/7,
which is roughly 180 CU-hours a month, and is why the Neon project is on the paid **Launch** plan,
not Free. Free's allowance ran out mid-August 2026 and every database-backed page returned 500 for
a day while nothing alerted (the health ring and the admin dashboard both need the database). Do not
move it back; see `docs/decisions.md`, "The database never sleeps, so the Neon project is on a paid
plan".

## Project Docs

Product documentation lives in `docs/`:

- `docs/product-spec.md` — product overview: the problem, vision, positioning, and delivery model.
- `docs/functional-spec.md` — the required customer flow and system functionality: signup, offers, redemption, email automation, dashboards, user roles, and hard requirements.
- `docs/decisions.md` — engineering decisions where the obvious approach was rejected for a
  non-obvious reason. **Read this before "fixing" something that looks wrong**, and add an
  entry when you make a call a future reader would otherwise undo. Notably: adding a Twilio
  webhook is not a small change (§1).
- `docs/provisioning.md` — the operational runbook for putting a real restaurant on the system:
  what an admin creates by hand, what the Places picker fills in, what is fixed at creation, and
  what the restaurant is handed. Update it when a provisioning step changes.

Read these before working on product features. Like this file, keep them up to date: if a change you make alters a flow, requirement, or behavior described there, update the relevant doc in the same commit.

## The marketing site

`/` is the landing page: `src/routes/+page.svelte` over one component per band in
`src/lib/components/landing/`, wrapped by the app-wide `header.svelte` and `footer.svelte`. Three
things there are load-bearing.

**The section ids are a contract.** `how-it-works`, `results` and `included` are what the header's
scroll-spy observes (`navLinks` in `header.svelte`, one `IntersectionObserver` over a thin band
across the middle of the viewport) and what the footer links to. Rename one and the nav quietly
marks nothing while two footer links scroll nowhere — nothing type-checks that.

**Nothing on the page may claim revenue, and every claim on it is checkable.** There is deliberately
no revenue figure anywhere in the product — the order is placed on the restaurant's own site and we
never see it — so the marketing copy cannot promise one. It carried "see the revenue it earned"
through the tracked-links pivot and had to be corrected; the same applied to the monthly summary
email, which is in `docs/product-spec.md` and in no code, so the page describes the live dashboard
and the message ledger instead. Reconcile copy against `src/lib/components/admin/handbook/` before
changing it: that is the newest written description of what the product actually does, and where
the timings, the channel defaults and the four dashboard tiles are stated once.

**`table-card.svelte` is pinned to the guest cream in both themes**, for the reason
`signup-preview.svelte` is: it draws a piece of printed card stock, and card stock does not repaint
itself when the reader flips the site to dark. It is the only thing on the marketing site that opts
out of the theme tokens, and every colour in it is a literal `oklch()` rather than a token.

**There is no ambient decoration anywhere in the product** — no blurred colour pools, no dot-grid
overlays, no pinging status dots, no marquee, no floating cards, no hover lifts. It was the
landing page's look and it had spread into the owner band, the admin band, the demo and the error
pages, where it said nothing and read as a template. The brand is its paper objects: the table
card, the dockets, the gift ticket, the message mocks. A "Live" chip is a static dot, because
"Live" is a setting, not an event. Nothing fades in on scroll either: the `reveal` action is the
pitch deck's alone, where a slide arriving is the presentation, and a landing band, the contact
page or a dashboard that hides its content until it is scrolled to is content a reader cannot
skim. Do not add the kit back to make a surface feel warmer; see `docs/decisions.md` §55.

**No em dashes in anything a user reads.** Not in page copy, labels, email bodies or subjects,
texts, `fail()` messages, the handbook, the pitch deck or seeded fixtures. Write the sentence
instead: a full stop, a comma, a colon or parentheses; a middle dot (` · `) where two labels sit
side by side. Never a hyphen or an en dash standing in for one. The em dash was the product's most
recognisable tell of machine-written copy, and 400 of them were removed in one pass in September
2026; code comments may still use them, and the `—` drawn in a tile or table cell for "no figure
yet" is a glyph, not prose, and stays.

**Type does the labelling, not letter-spacing.** A heading carries its own weight, so there is no
tracked-caps kicker above one — "The problem" over "They loved dinner." said the same thing twice.
Tracked caps survive only where they label a printed object (the table card, a docket, the gift
ticket, a pitch piece), a real sequence marker (a timeline's "Day four") or a data table's column
heads. A tile's or a card section's label is sentence-case `text-sm`. The display serif is for
page and section titles; a card's title is sans. `--primary-ink` is set dark enough (L 0.54) to hold
AA as 11px text, and is mirrored by hand in `guest-page.svelte`, `src/error.html` and the email
`PALETTE`.

Two utilities in `src/routes/layout.css` exist for these surfaces: `grain` lays an inert
`feTurbulence` overlay over a `relative` host (the host owes `overflow-hidden` if it is rounded),
and `--animate-draw` draws an SVG stroke on once — the element sets `--draw-length` and its
`stroke-dasharray` to the same path length, and the reduced-motion block clears the offset as well
as the animation, or the stroke would never appear at all.

### The contact page

`/contact` is the one form on the public site that mails us, and it is **email-only** — it writes no
row, so a send Resend refuses is a message nobody will ever read. That is why the failure copy says
so and hands over the address instead of the usual "thanks, we'll be in touch", and why the same
message never appears on `/admin/leads`: the inbox is the record (the handbook's _Demo leads_
section says this to the admin). It goes to `platformNotifyRecipients()` — `LEAD_NOTIFY_EMAIL`, the
same list the demo-lead alert and the job-health alarm use — with `replyTo` set to whoever wrote in,
because `EMAIL_FROM` is send-only and Reply is the whole point of the alert.

**Nothing is mailed back to the sender**, deliberately: a form that mails a stranger is a form that
can be pointed at one. The success panel is therefore the only receipt there is, it says as much on
its face, and an autoresponder added later has to change that copy in the same commit. The hidden
`website` input is a honeypot and is answered with _success_ — an error tells a bot which field gave
it away — and three `contact:` rate limits (per IP, per address, per day) stand in front of the send,
the same shape `/login` uses.

`CONTACT_EMAIL` in `$lib/constants.ts` is the address the page prints, the copy button copies, the
footer links and the failure message names. One literal, four readers. (The legal pages and the
pitch deck still write it out; they are prose, and were not worth the import.)

### The signed-in shell

`/dashboard/*` and `/admin/*` wear the **app** variant of `header.svelte` and `footer.svelte`
(`app` is passed from the root layout off the route id): the wordmark, the theme and account
menus, and a one-line legal footer. The marketing nav, its scroll-spy, "Log in" and the demo CTA
belong to the public site and must not come back onto an owner's or an admin's screen — an owner
had been sold "The dashboard" on every page after signing in. The root layout also draws a 2px
navigation bar while `navigating.to` is set, after 150ms so fast moves never flash it.

Every horizontally scrolling tab rail takes the `rail` action (`$lib/actions/rail.ts`) and the
`rail-fade` utility: the current tab is scrolled into view and a clipped edge fades, because at
390px the rails used to hide "Handbook", "Failed sends" and "QR & print" with no sign they existed.

The call to action is `Button` with `variant="cta"` (or `cta-inverse` on the amber band) and size
`cta` / `cta-sm`; a guest-page door is `size="guest"`, 48px. Do not hand-write the pill with its
arrow in a nested circle again — it had seven copies and seven shadows.

## The sign-in page

`/login` is chrome-free — it is in `BARE_ROUTES` alongside `/pitch` and the guest pages — and is
built as an artefact beside a form: `src/lib/components/login/sign-in-art.svelte` on the left,
the email/code form on the right. `docs/decisions.md` §49 has the reasoning; four things there are
load-bearing.

**The art panel is pinned to an espresso night in both themes**, for the reason `table-card.svelte`
is pinned to the guest cream: it is a picture, and a picture that repaints itself when the reader
flips the site to dark is no longer the picture. Every colour in it and in `docket-spike.svelte` is
a literal `oklch()`. **Only the panel is pinned** — the form beside it is fully themed, and the
amber hairline between them is amber precisely because it has to read against a cream page and an
espresso one. The panel becomes a short band below `lg` and drops the spike; the wordmark and the
display line stay at every width, since they are what make this a CustomersFly page.

**The page owes what the header and footer used to carry.** The wordmark in the panel is the only
way back to `/`, and the two legal links sit under the form. Take either away and a chrome-free
route becomes a dead end.

**The code step draws its six slots on a docket** — tear line, punched notches, Fraunces numerals —
because the sign-in code is the same kind of object the guest receives, which is the one thing this
page can say that no other page can. The caption in the panel says it in words. Do not restyle it
back into a plain card.

**The clock is the server's number.** `OTP_EXPIRY_SECONDS` is exported from `auth.ts` and carried
over by the login `load`; the page must never write "10" of its own. The countdown and the
thirty-second resend pause are cosmetic — the server's expiry and its three rate limits are what
hold — and `sentAt` is page state rather than anything derived from `form`, because a mistyped code
re-renders the same step and must not restart a clock the server never restarted.

**The server side is untouched and must stay that way.** An unknown address still reaches the code
step having sent nothing, and one message covers every way a code can be wrong. Copy that gets more
helpful about _which_ address has an account turns the form back into an account-existence oracle.

## The live demo

`/demo` is a guided walkthrough, not a page: four beats across six routes — the hub, the demo
restaurant's own `/{slug}/vip`, `/demo/messages`, `/go/{token}` (the offer page, since the demo
restaurant has both doors), `/demo/ordering` (where its online door lands) and `/demo/dashboard`. `docs/functional-spec.md` §8 is what it has to do; the rules below are how it is
built.

**The four beats are written once**, in `src/lib/components/demo/steps.ts`, and their **order is
their number** — nothing carries a step number of its own. It imports no component, for the reason
`pitch/deck.ts` does: that is what lets `steps.spec.ts` pin the arrangement in a suite that renders
no `.svelte` file, and the arrangement needs pinning because the hub takes the owner act's step
number from a fixed offset of 3. The icons live in the hub, the one surface that draws them.

**`demo-stepper.svelte` carries two different numbers, and conflating them is the trap.** `step` is
where the reader is; `done` is how many beats they have actually finished, and only `done` puts a
tick on a chip. They come apart on the first click: the hub offers "read the messages first" to
someone who has signed up for nothing, and `step - 1` would tick a signup that never happened. Each
page passes what its own load can prove — `hasOffer`, `ownOffer`, `visitor.clickedAt`,
`visitor.redeemedAt` — and no more. The bar is sticky under the app header (`top-17`) on the app-themed pages and at `top-0` on
the two guest-themed ones, which are `BARE_ROUTES` and have no header above it.

**Progress comes from one signal, and the hub says so.** The only things recorded are that the
offer exists and that it has been used — through either door — so four beats collapse onto three
positions — `none` / `offer` / `used`, off the `cf_demo_offer` cookie. Reading the message is
recorded nowhere, which is why a tap settles the first three steps at once and why the fourth
**never** settles: nothing marks a dashboard as read, and a mark invented for it would be invented
progress.

`step-card.svelte` draws a beat in one of four states, and the fourth is the one worth keeping.
`done` collapses to a line with a Revisit link, `current` is the only card with a button, `locked`
says what unlocks it rather than going grey — and `ready` is open but not next. The walkthrough
really does open two doors after signup, since the confirmation page hands over the tracked link
directly, so drawing step three shut would be a claim the visitor can disprove by clicking it.

**Every message surface says whether it is really sent.** The demo sends the welcome pair — email
and text, at signup, to whatever the visitor typed — and _nothing else_: a demo click is anyone's,
so mailing follow-ups off one would mail strangers (§8). `/demo/messages` therefore previews all
three stages and badges each with which it is, and `/demo/ordering` says the same thing under the
three consequences of a tap. Do not write copy there that promises a follow-up will arrive.

Which channels a stage uses is **read from the campaign's columns** (`channels`,
`reminderChannels`, `reviewChannels`), never described in prose — the same rule
`automation-preview.ts` follows for owners, and the reason the reminder's panel explains that its
texts start switched off instead of showing a text nobody gets. The SMS previews build their own
real-length `/go/{token}` and `/review/{token}` URLs for the reason that file does: a short
placeholder leaves room the real send has to clamp and reports a segment count no real message has.

`/demo/ordering` has a load because the promo code on it must be **the code in the guest's
message** — the gift the visitor picked when the cookie names an offer (the online door is what picks one), the
welcome's first template otherwise. The demo's welcome offers **two** gifts (`DEMO_WELCOME_SECOND`,
written by `ensureSeedTemplate` under a derived id), so the walkthrough shows a real choice — and
with two, the welcome text names both and carries no code. It
was a hard-coded `TIRAMISU` first, which is a string that goes stale the day the demo's offer is
reworded.

`/demo/dashboard` rebuilds the owner dashboard's header band — mark, name, a "Demo · sample
figures" chip (the same words the demo restaurant's real owner band wears), segmented rail — rather
than linking to it, because the last beat's whole claim is that this is the screen a real owner
opens. The two tabs the demo does not carry are rendered as marked
spans, not dead links. Below the band it is the same `results.svelte` every owner gets.

## The offer page

`/go/{token}` is the one URL every guest offer message carries, and it must stay that URL: the SMS
templates are sized to it and it is already in inboxes. What it does follows
`restaurant.redemption` (`docs/decisions.md` §50) **and whether the guest still has a gift to
pick** (§52). For an **online-only** restaurant with one answer — one gift, or a pick already made —
the `load` stamps the click and 302s to that gift's destination, exactly as the old GET handler
did, and `server.spec.ts` runs every one of that handler's cases against the branch. Otherwise it
renders `+page.svelte`: one `src/lib/components/guest/gift-ticket.svelte` per gift while the guest
is choosing and the pick alone afterwards (built from the ticket at commit `f750e4c`, tear line and
stamp included), with a form per door. An **online-only** restaurant whose guest has not picked
gets the page too, online doors only — redirecting to the first gift would pick for them.

An offer carries a **gift per `offer_item`** and the guest takes **one**: the first door tapped on
any gift writes `offer.chosen_item_id` in the same conditional UPDATE that stamps the door, and a
door on another gift is refused (`CHOICE_REFUSED`, `refused: 'chosen'`). Both doors take the item's
id in the POST body, looked up among every gift on the offer the URL's token resolved to
(`itemFrom`) and re-checked inside the write (`itemBelongsTo`); the token stays the only credential
and a foreign id is a 404. Every surface that renders an offer's text — this page, the signup
re-send, retries, the reminder, the demo — goes through `giftsToShow`, so a guest is never shown a
gift they can no longer take. A guest with one gift sees exactly the page the component was
extracted from — the mark and the name inside the ticket's own header, via the `masthead` snippet —
and a choice puts them above the stack with a printed "No. 2" in each ticket's corner.

**While choosing, a ticket offers "Choose this gift" instead of its doors, and its code stays
hidden.** Choosing one is page state (`selectedId`) and writes nothing: that ticket shows its code,
its doors and a line saying that using it makes it the pick, and every other gift folds to a row that
can be chosen instead. A refusal selects the gift it names, so its message is drawn where the guest
can see it. The server is unchanged: the pick is still the first door tapped (§52, "Choosing before
using").

**Two doors are drawn at equal weight, and the pick warning sits above them.** The page cannot
know whether the guest is at the table or at home, and a filled "Order online" over an outline
"Redeem in store" decided for them — the bright one is the thumb's target, leaves the site and
writes the pick. A gift with one door keeps the fill.

Six things there are load-bearing. **The doors are POSTs** — `?/online` stamps the click and
redirects, `?/redeem` runs `redeemOffer` in `src/lib/server/redeem-offer.ts` — because a GET that
stamped anything would count every mail scanner and hover preload as a guest. **The online form
carries no `use:enhance`** and must not: its action redirects off this origin, and `applyAction`
would hand that to `goto()`, which refuses. **The server sends an age, never an instant** —
`redeemedAgoMs` from the load, and from the action — and the page anchors it to the device
clock through `$lib/redeem-window` _before_ awaiting the load re-fetch, so the staff screen appears
the moment the tap lands and a skewed phone clock cannot distort the countdown. **The window is
ten minutes on entry and exit**: a reload inside it keeps the countdown, a tab left open past it
settles to the stamped badge, and an old redemption never shows the screen again. **The live
anchor carries its gift's id**, because between a redeem landing and the re-fetch every ticket is
still drawn and only the tapped one may show the staff screen. And **every refusal names its gift**
(`fail(409, { message, item, refused })`), so a 409 is raised on its own ticket — and a lost pick is
also raised above the page, since its ticket stops being drawn once the page learns of the pick.

The online door lands on a gift's own link, else the restaurant's page read live: an offer
template may carry one (an item page, a POS deep link), snapshotted onto each `offer_item` at issue
like the description and promo code. Every issuer — the signup action, `fan-out.ts`'s `ensureOffer`
via the drain and the birthday job — copies it; a new issuer that forgets sends its guests to the
restaurant page (§51).

**The pick is `offer.chosen_item_id`, and only the two door writes set it** — `stampClick` in
`src/lib/server/offer-items.ts` and `redeemOffer`. Both are one conditional UPDATE, because neon-http
has no transactions and the pick must not come apart from its stamp: that is what keeps the column
non-null exactly when the offer is engaged, and why every counter, `unengaged()`, `engaged()` and
`engagedAt()` stayed exactly as they were (§52). A single-gift offer is not picked at issue —
`chosenOf` reads its only gift as the answer — and `ensureOfferItems` tops an offer up only while it
is unpicked.

Every guest page is printed in the **restaurant's ink** — `restaurant.accent`, a key into the eight
measured colours in `$lib/guest-accent`, passed to `GuestPage` as `accent` and set on `:root` as
`--primary-ink`, `--mark-soft`, `--primary`, `--primary-foreground` and `--ring` (the dialog is
portalled, so a wrapper would miss it). The fill follows the ink as well as the text: buttons, the
ticked checkbox and the focus ring are what a guest acts on, and leaving them amber put our colour
on the restaurant's page. The house amber keeps its light fill with dark text. The paper stays
cream for everyone. Never store a free colour: `guest-accent.spec.ts` measures every ink
against the cream, and that is the only reason small ink text on a ticket is safe (§56).

The route is in `RESERVED_SLUGS` and `BARE_ROUTES`; the payload carries no customer name and no
token, since the URL is a bearer credential scanners prefetch. It is also one of the root layout's
`GUEST_ROUTES` — with `/[slug]/vip`, `/unsubscribe` and `/resubscribe` — which **stay chrome-free
when they fail**: a retired link or an unknown slug renders the route's own `+error.svelte`
(`guest/guest-error.svelte`) on the guest paper, never the app's error page with its demo pill and
sales footer. A guest holding a restaurant's card is not our funnel. `redeemOffer` is one conditional
UPDATE on the offer — unredeemed, and unpicked or already picked this gift — and nothing else — the
review request is the hourly job's (`engagedAt`), and `offer_customer_active_uq` stays a full
index: a redeemed gift is spent, not vacated.

The signup screen hands the token over **only for the demo restaurant**; a real restaurant's guest
gets it by message alone, which is what makes the token a credential worth having (§50). A guest
is unique per restaurant by phone as well as by email — `customer_restaurant_phone_uq`, and the
signup flow's lookup by email then by number — and `customer.phone` is stored as E.164 from 0031
on.

## Campaigns

The campaigns surface lives at **one** URL — `/dashboard/[slug]/campaigns` — which an admin opens
for any restaurant through `requireMembership` (`docs/decisions.md` §38). It had an admin twin at
`/admin/restaurants/[id]/campaigns`, built when an admin could not reach the owner surface at all;
§38 removed the reason and the copy went with it. **Do not add a second URL for it.**

The routes are wiring only. `src/lib/server/broadcast-routes.ts` owns the list and the composer;
`src/lib/server/automation-routes.ts` owns the always-on campaigns, one page each at
`…/campaigns/automations/[type]` (`[type]` validated against `AUTOMATION_TYPES`, 404 otherwise).
Both are factories taking a `resolve` that names the restaurant, and that seam stays with one
caller: a POST runs no parent load, so the `resolve` a route passes is the whole authorization in
front of every action — and it is what the specs drive the actions through, rather than the page.

**An automation owns an ordered set of offers**, through `offer_template.campaign_id` — so
`campaign.template_id` is a **broadcast's alone**, enforced by the `campaign_template_broadcast_only`
CHECK, and `libraryTemplates` is a `campaign_id is null` filter rather than an anti-join. The
welcome offers every active one for the guest to pick from, up to `MAX_WELCOME_OFFERS`; the birthday sends one, enforced
in the actions rather than by an index. `offers.ts` holds the five writers
(`add`/`save`/`move`/`retire`/`restoreAutomationTemplate`), each scoped by restaurant **and**
campaign so a posted template id from another restaurant's page matches nothing. Offers are
**retired, never deleted**: `offer_item.template_id` is RESTRICT and the per-offer figures are the
offer's history — which is also why `deleteTemplate` and `saveBroadcast` had to add
`campaign_id is null`, since `campaign.template_id`'s RESTRICT no longer protects an automation's
offers from the library. `ensureCampaign` still writes the **first** offer, for the admin form and
provisioning; it is campaign-first now and derives the seed template's id from the campaign
(`seedTemplateId`) so two concurrent provisioning requests converge on one row.

**An automation with no active offer is a signup page that 500s**, so `retireAutomationTemplate`
counts the set inside its own UPDATE rather than checking first — and the offer-set actions resolve
their campaign through `findCampaignRow`, not `findCampaign`, because the latter reports that state
as no campaign at all and would 404 the one action that fixes it. The residual window is two
statements overlapping, and `healEmptyAutomation`, which every admin settings save calls, is the way back (§54). See
`docs/decisions.md` §52.

An automation's page previews **every message it sends** through
`src/lib/server/automation-preview.ts`, which calls the real template functions rather than
re-rendering their content — they are pure functions of plain scalars, so there is no second
rendering path to drift. Three things there are load-bearing: the SMS preview builds its own
`generateOfferToken()` URL (a short placeholder leaves room the send has to clamp and reports a
segment count no real message has — `/demo/messages` learned this first), a stage whose channel
is off returns `sms: null` so the panel says why instead of showing a message that will not be sent,
and the welcome and reminder previews take the **whole offer set** while the birthday's takes the
set's first — the same split the templates themselves make.

The **welcome and reminder emails take `offers: OfferLike[]`** and draw a voucher each
(`offerTickets`) and ask the guest to pick one — `joinOffers` joins with "or", because "and"
would promise every gift; the birthday and broadcast templates keep the single shape, because their offers
are single. The **text** goes through `smsOfferText` in `src/lib/offer-text.ts`: one gift keeps its
own code, several become one short line saying how many there are to pick from, with **no code at
all**: a joined list of descriptions was clamped mid-offer by the templates, a segment cannot hold
two codes, and the page behind the link carries each code beside its own gift. Every caller — the
signup send, the sequence's reminder leg, the retry worklist, the preview and `/demo/messages` —
goes through that one function.

`src/lib/server/campaign-stats.ts` scopes counts to one `offer.campaignId` and reuses `localDay`
and `BY_DAY` from `dashboard-history.ts` — a second `to_char(… at time zone …)` would be a second
answer to which day a late-evening click fell on. `automationTotals` is the counts alone and
`automationStats` adds the daily series; the campaigns _list_ wants the former, because neon-http
sends one HTTP round trip per statement and the list draws no chart. `offerStats` is the third, and
the one a set makes possible: `issued` counts the `offer_item`s made from each template (the guests
who had it to choose) and `used`/`clicked`/`redeemed` count the offers that **picked** it, joined
through `offer.chosen_item_id`. A pick is written only by a door tap, so `used` sums across the rows
to the campaign's own figure — `offer-results.svelte` heads the columns Offered and Picked and says
so.

Two things the page must not misreport, both of which it did first: a **paused** restaurant sends
nothing (`canEmail`/`canSms` gate on `pausedAt`), so the badge and a banner say so rather than
leaving "Active" over mail that is not moving — `listPageData` carries `paused` for exactly this,
and the always-on cards and the one-time list both state it, since `startBroadcast` refuses while
it is set; and the confirmation before turning texts on is
given the audience that switch _actually_ reaches — not the SMS list, which none of these automations
sends to.

Each text switch needs its **own** audience sentence, and this is the trap: the welcome text fires
at signup so it reaches nobody already on the list, but both follow-up stages are sent by
`runSequence` off offers already inside their windows — flipping `reminderChannels` texts every
guest four to seven days into an unclicked offer on the very next hourly pass, and flipping
`reviewChannels` texts every guest whose first click on their ordering link is already one to
three days old. Sharing one sentence across them told the owner the exact opposite.
`ownMessageAudience`, `reminderAudience` and `reviewAudience` in `automation-routes.ts`; the stage
audiences select on `windows()` exported from `sequence.ts`, so the dialog and the job cannot
disagree about where the window starts.

Each follow-up stage has its own channel column — `reminderChannels` (default off for texts) and
`reviewChannels` (default on) — and each follows only some campaign types: reminders follow the
welcome and birthday automations, the review request follows welcome alone, and broadcast-issued
offers get **no follow-ups at all**. `STAGE_CAMPAIGN_TYPES` in `sequence.ts` is that policy in one
place, applied in the due-queries and `countAgedOut`. See `docs/decisions.md` §30 before widening
either list.

The **review request is sent by the hourly job off the guest's first engagement**, one to three
days after the earlier of `offer.clickedAt` (the online door) and `offer.redeemedAt` (the in-store
door) — `engagedAt()` in `sending.ts`, immutable once either is set, so a guest who does both is
asked once (each is the closest signal to "they ate", and the day's delay puts the ask after the
food). The reminder's predicate is the mirror, `unengaged()`; both live in `sending.ts` beside
`offerBlocksSend`, the same rule in row form, so the job, the age-out count, the audience sentences
and the admin retry cannot disagree. There is no inline send at any event; `claimMessage` is
what stops a repeated pass sending twice, and a `failed` row deliberately blocks the stage because
that guest belongs to the admin retry worklist. Message arguments live in `review-request.ts`,
which is the one place that knows the email carries the raw `googleReviewUrl` and the text carries
the `/review/{token}` redirect. See `docs/decisions.md` §40 before changing the trigger or the
window.

Confirmations use `AlertDialog`, and two rules come out of getting them wrong: the submit button
belongs to a form **inside** `AlertDialog.Content` (it is portalled to the end of the document, so
a button in there is in no form that wraps the dialog), and a dialog whose `Action` is given
`type="submit"` no longer closes itself — close it from the `enhance` callback. The channel
switches never branch their markup on state: rendering a plain switch when on and a dialog trigger
when off means the click that switched it off lands on the freshly-mounted trigger and immediately
asks whether to switch it on.

## Admin console

`/admin` is a console, not a table. Two rules there are load-bearing and easy to undo by tidying;
`docs/decisions.md` §43 has the reasoning.

**Its header band is deliberately not the owner dashboard's colour.** Same structure — mark, title,
segmented rail — with a shield instead of the restaurant's logo, no amber wash, and an inverted
pill under the current tab. An admin holds three views of one restaurant at once and the band is
what says which surface they are on. Keep the shape, do not restore the palette.

**Every restaurant carries all three of its destinations, labelled by whose screen each is** —
`restaurant-links.svelte`: Manage (`/admin/restaurants/{id}`), Owner view (`/dashboard/{slug}`,
new tab) and Guest signup (`/{slug}/vip`, new tab). Not "Dashboard" and "Signup", which name
features and leave the audience to be remembered. `/dashboard/{slug}` needs no demo special case —
an admin is an owner of every restaurant there (§38).

`restaurant-card.svelte` is one restaurant, and renders the guest's own `brand-mark` rather than a
bare `<img>`: half the list having no mark at all is what made every row look alike. It carries the
restaurant's **failed-send count** as a zero-suppressed red chip linking to the worklist —
`failedSendCounts()` in `retries.ts`, one grouped query for the list — because it is the only alarm
number in the product and a list that hid it had an admin opening every restaurant to find it. Its seven-day
signup line is the dashboard's own `sparkline.svelte`, not a second chart — a `layerchart` instance
per row would be a heavier drawing of a smaller claim, and that component's contract binds here as
it does on a tile: it is `aria-hidden` decoration, so **the card must state the same figure in
text** ("N signups in the last 7 days"), and that caption is summed from the series it sits beside
rather than sent alongside it. The series comes from `restaurantActivity`, which buckets by each
restaurant's _own_ timezone through the same `localDay` the dashboard uses — the zone may be a
column there, which is the only reason one query can serve a list of restaurants in many zones.
Its window is cut from the `now` passed in, both ends, so the anchor and the cutoff cannot come
from two clocks. `setup-gaps.svelte`
is shared with the restaurant's own page in four variants — `chips` for the card, `full` for the
detail page, `compact` for a table cell, and `checklist` for the settings page's opening panel —
so the list and the detail page cannot disagree about "ready". `checklist` is the only one that
lists the _settled_ checks too, so it needs the full `SETUP_CHECKS` array as a `checks` prop:
a component cannot import `$lib/server`, so the page's load carries it over rather than the
template writing the copy out twice. The list's filter appears only past six restaurants, and the schedule strip leads the page
because this page is the last trigger in the job-health ring (see **Deployables**).

The rail also carries **one door out of the console**: Pitch deck, an anchor to the public `/pitch`
in a new tab, marked with the outward arrow the restaurant pages' doors wear. It is never the
current tab — an admin reading the deck is not on an admin surface — and it is a link rather than a
page under `/admin` because a second copy of the deck behind the guard is a second one to keep in
step. Handbook stays last regardless.

A restaurant's **Customers** and **Offers** pages search by guest — a case-insensitive substring
of name, email or phone, `guestMatches` in `customers.ts`, which `offer-list.ts` reuses — as a GET
`?q=`, because the lists are paged on the server and a filter over the rows on screen would miss
the guest on page nine. Below `md`, Customers is a stacked list rather than a table, since the
nowrap cells used to drop three columns off the right of a phone.

`/admin/leads` is the same console in list form: a lead is a restaurant owner to call, so the
address and the number are the two controls on each row. `notifiedAt` there is **our** alert mail,
not anything the lead received — a null means the row arrived and nobody was told, which is the one
failure that page reports. The lead count in the nav comes from the admin `+layout.server.ts`.

### The handbook

`/admin/handbook` is the operator's manual, and it is a **console-level** page — a rail tab beside
Restaurants and Demo leads rather than anything under a restaurant — because everything on it is
true of the product rather than of a row. §44's closing note names that placement in advance.

It has **no load, and must not gain one.** Nothing on it comes from a query, the admin layout
already supplies the account, and the page most likely to be opened while something is broken is
the worst one to make depend on the database — a quota exhaustion once returned 500 from every
DB-backed page for a day (see **Deployables**). The same reasoning is why it carries no
restaurant-specific links: `/admin/restaurants/{id}/qr` is written as a path in `<code>` and only
routes needing no id are anchors, since a sample id is a link that dies with that restaurant.

`docs/provisioning.md` stays the runbook, and the handbook is neither its copy nor its summary. The
runbook records what an admin does, in order, for a reader with the repo open; the handbook adds
what the owner is looking at afterwards and what running the thing costs, for a reader signed into
`/admin` with a restaurant on the phone. Where both describe one step the runbook is the longer,
and the handbook links the console rather than restating the detail. **Deployment procedure is not
handbook material** — the `CREATE INDEX CONCURRENTLY` runbook and the `wrangler secret put` block
address a reader holding production credentials, change with the pipeline rather than with the
product, and would drift unwatched inside a `.svelte` file. The two adjacent facts that _do_ belong
are stated as behaviour rather than as commands: previews neither text nor run the schedules, and
the Twilio console work is the only way to see the delivery failures the ledger cannot.

**Behaviour described there goes stale silently** — nothing type-checks a sentence, and an admin
following a handbook one release behind onboards a restaurant wrongly and hears about it from a
guest. So a change to what an admin does, to what an owner sees or may edit, to what the schedules
send, or to what one of the named traps costs, updates `src/lib/components/admin/handbook/` in the
same commit: the rule **Project Docs** carries, applied to the one copy of it that is not in
`docs/`. That is why the sections are four files rather than one page — the edit lands in the file
holding the changed fact — and why the reviewed date on the page moves only when a section has
actually been walked again.

The rail's anchors live in `handbook/sections.ts` while the headings are written in the section
components, so the two _can_ disagree; `sections.spec.ts` is what stops them, failing the suite on
a rail row that scrolls nowhere, a heading no row reaches, and a hard-coded link to a route that no
longer exists. `docs/decisions.md` §47 has the rest.

### One restaurant, five pages

Everything under `/admin/restaurants/[id]/` shares a band —
`[id]/+layout.svelte` over `[id]/+layout.server.ts` — and that band is the _second_ level of
navigation the console has. `docs/decisions.md` §44 has the reasoning; three things live in it and
each is true of every page below rather than of one of them:

- **Identity** — the guest's own `brand-mark`, the name, the slug, and whether it is sending. A
  page below never repeats the name; it leads with its own work, the same rule
  `dashboard/[slug]/+layout.svelte` follows.
- **The doors out** — Owner view (`/dashboard/{slug}`) and Guest signup (`/{slug}/vip`), both new
  tabs, both labelled by whose screen it is (§43), and a **restaurant switcher** that lands on the
  _same section_ of another restaurant, exactly as the owner dashboard's does.
- **The rail** — Overview, Customers, Offers, Failed sends, QR & print. `failedSends` is loaded by
  the layout, not the overview page, because its count rides that tab everywhere.
  QR & print also holds the restaurant's **partner codes** — a list, and a page per code at
  `qr/partners/[key]` that `isCurrent` keeps under the same tab — rather than a sixth tab (§53).

On these pages **the console's own band steps back** to one breadcrumb line — Admin console /
All restaurants, and the signed-in address — so the restaurant's band and rail are the only
navigation under the app header (`admin/+layout.svelte`, on `page.route.id`). Title, console rail
and restaurant rail together were three tiers before a page began.

So a restaurant's sub-page carries **no back link and no restaurant name of its own** —
`back-link.svelte` is gone, and `section-heading.svelte` (title, `description` snippet, `actions`
snippet) is what those pages open with instead. The overview holds only what an admin _does_ to a
restaurant — setup, sending, access, settings — plus three linked counts; the doors it used to
carry as look-alike cards are the rail's job now. **Do not put navigation cards back on it.**

### The restaurant form, on both pages

The eleven fields an admin fills in at creation exist on two surfaces, and `restaurant-fields.svelte`
holds their markup **once**, rendering one `section` per instance. The groups and their order are
`restaurant-form-sections.ts` — identity, offer, brand, contact — shared so the create form and
the settings form cannot disagree about which group a field is in. A caller owes **every** section
its mode lists: `googlePlaceId` is a hidden input inside `identity`, and a group left out is a column
silently submitted empty. The Places lookup **leads** the create form ("Find on Google", it fills
the fields under it) and **follows** the fields on the settings page ("Re-sync from Google"): an
existing restaurant opening on a search box read as being provisioned again.

**After creation the settings page holds the provisioning facts alone** (`docs/decisions.md` §54).
The welcome offers, the ordering site, the reply-to address and the logo are the owner's, edited on
the owner dashboard, which an admin opens through Owner view. So the settings page renders
`SETTINGS_SECTIONS` with `mode="settings"` — no `brand`, `offer` reduced to the redemption select plus
two doors out to the owner's Campaigns and Settings, `contact` reduced to the review link — and saves
through `parseRestaurantSettings`, which reads six fields and returns exactly the six columns the
save writes. **Do not put an owner field back on it**; that is the duplicate §54 removed. The save
refuses a switch to a mode with an online door while the restaurant has no ordering site, and never
refuses a save that leaves the mode alone. The setup checklist's owner-owned gaps (`ordering-url`,
`contact-email`) link out to the owner's Settings (`#ordering-site`, `#guest-replies`) in a new tab.

- **`/admin/restaurants/new` walks the groups as three steps.** It is still **one `<form>`, and no
  step is ever unmounted** — a file input's selection does not survive leaving the document, and
  one POST carries the logo with everything else; hidden steps are `hidden`, not `{#if}`. That is
  also why Back/Continue/Create are `type="button"`: a `required` field inside a hidden step fails
  validation with nothing focusable to complain about, so those handlers find the first `:invalid`
  field, open its step, `await tick()`, and only then `reportValidity()`. Never make Create a plain
  submit — the browser refuses silently.
- **`/admin/restaurants/[id]` stacks the groups as cards**, with Owner access and Sending after
  them — no table-of-contents rail beside them, which was a fourth tier of navigation (the setup
  checklist is what jumps to a section) (each runs its own action, so neither can live inside the settings form).
  The Save follows the scroll and says whether there is anything to save; `dirty` compares against
  the stored row **through `parseRestaurantForm`'s own normalisations** — trim throughout, upper on
  the promo code, lower on the contact email — or a save comes back still claiming to be unsaved.

The offer group writes the **first** welcome offer and says so — a welcome can offer up to five, and
the rest are the owner's, on their Campaigns page (§52). `ensureWelcomeCampaign` is what enforces
that: it edits offer #0 and never reaches past it.

`signup-preview.svelte` draws the guest's side of those values live on both pages, and is pinned to
the guest cream rather than themed: a guest scanning a table card gets that palette whatever mode
their phone is in. It draws that **one** offer, deliberately — it renders the form's own live
values, and the form has one box. It is the reason `brand-mark.svelte` takes an optional `src` — a logo picked but
not uploaded has no key to be fetched by, and the preview still has to be the component a guest
meets.

Two traps in there. The layout also returns `restaurant`, which a sub-page's own load shadows —
harmless, and each sub-page keeps its `restaurantFromParams` call deliberately, since the export
endpoints beneath these routes run no layout load and their specs build events by hand. And
`Field` in its vertical orientation puts `w-full` on every direct child, so a fixed-size element
dropped straight into one gets stretched — the logo preview in `restaurant-fields.svelte` was a
48px-tall `<img>` spread across the column until it was wrapped.

## Seeding the dev database

`npm run db:seed` is **dev only** — it deletes and rebuilds a restaurant wholesale, belongs in no
deploy workflow, and must never be pointed at production. It builds a fake restaurant
(`bella-vista-kitchen`) with ~190 days of guests, offers, link clicks, ledger rows and review
readings, plus an owner login it prints at the end. Its welcome offers **three** gifts and its
engaged guests pick them 55/30/15, which is the shape worth fixturing: one offer exercises neither the
choice on the offer page nor the per-offer figures. Picks are written after the items
(`applyPicks`), because an offer names one of its own items. It also creates two partner codes, up
since 75 days ago, and credits a share of the guests who joined after that day to each. It wipes and rebuilds only its own restaurant
and owner, and refuses to touch the demo.

**Two guards stand in front of the wipe, because it deletes a restaurant and everything under it.**

The slug is not proof of ownership — it is an ordinary restaurant name, and `DATABASE_URL` points
wherever `.env` says. So the seed stamps each restaurant it creates with a marker campaign
(`type = 'seed-fixture'`, invisible to the app since every query filters `type` to `'broadcast'` or
an `AUTOMATION_TYPES` value), and **refuses to delete a restaurant that does not carry one**. That
check has no override on purpose; a flag would make it advisory, which is the same as not having
it. A pre-existing restaurant on that slug has to be removed by hand.

Separately it refuses to run at all when the database holds restaurants that are neither the
fixture nor the demo — the "is this really a scratch database?" gate. That one _is_ waivable with
`SEED_FORCE=1`, since a dev branch carrying a provisioned restaurant is a real situation, and the
marker still protects every one of those restaurants regardless.

**The owner account is deleted by recorded id, never by inference.** The marker row carries the
`user.id` of the one account the run created (in `campaign.body`, which means nothing on a row of
that type). Selecting "every `role = 'owner'` member of the fixture" instead reads like a
description of the fixture's own login and is actually a description of _anyone given a look at
it_ — and owners belong to several restaurants, so deleting one takes their sessions, their
credential and every other membership with it by cascade. If the address is already taken by an
account the seed did not create, it refuses rather than clearing the way.

**The seeded owner has no password**, because no account does: `auth.ts` has `emailAndPassword`
switched off entirely — the shared staff credential that once justified it left with the
tracked-links pivot — so a password-backed login is a path no real account can use. The seed
originally wrote one anyway, which bought a login that needed no mail and cost a fixture
exercising a dead path, plus a known password on any database it touched. For browser testing,
sign the owner in the way a real owner does, or mint a session row directly.

The owner's address is the first entry of `LEAD_NOTIFY_EMAIL`, **plus-tagged** — owner sign-in is a
one-time code by email, so a `.test` address cannot be signed in as, and the bare address is one
the CustomersFly team already holds an _admin_ account under. `user.email` is unique, so seeding on
the bare address would collide, and the wipe's delete-by-address would remove a real administrator's
login on every reseed. Both user deletes in `wipe()` are also restricted to `role = 'owner'`, so
that failure needs two mistakes rather than one.

It is plain Node, not Vite: `$lib/server/db` reads `$env/dynamic/private`, so the script builds its
own Drizzle client and writes campaign and template rows directly instead of calling
`ensureCampaign`. `scripts/ts-resolve.mjs` is preloaded to resolve the app's extensionless relative
imports, which Node's ESM resolver rejects and Vite does not. Keep `scripts/seed-dev.ts` to
erasable TypeScript — Node strips the types itself, so no enums, namespaces or parameter properties.

Values come from an FNV-1a hash of each day, never `Math.random()`, so reseeding produces
byte-identical charts — same reasoning as `demoHistory`. It seeds **190** days because
`dashboardHistory` fetches 182 and a provider owes `HISTORY_DAYS + 1`; the review readings
deliberately start _before_ that window so `reviewBaseline` is non-null.

## Tests

- `npm test` — the whole suite, once. `npm run test:unit` watches. `npm run test:coverage` reports
  coverage with no threshold attached.
- **Both deploy workflows run `npm test` before anything ships** — on every PR update ahead of the
  preview deploy, and on push to `main` ahead of the migration and the two worker deploys.
- Needs no secrets, no network and no database: DB-backed tests run against an in-process PGlite
  migrated from the same `drizzle/` folder production uses, and the providers are mocked. Values
  come from the committed `.env.test`.
- The harness is `src/tests/support/` — `db.ts` (the PGlite instance and `resetDb`), `seed.ts` (row
  builders), `providers.ts` (email/SMS mocks and `resetProviders`), `env.ts` (`setEnv` for varying
  environment variables), `server-mocks.ts` (the `server` project's suite-wide module mocks),
  `msw.ts`, `svix-sign.ts`. Specs live next to the module they cover, except
  `src/tests/meta.spec.ts`.
- Two vitest projects: `server` runs nearly everything with `isolate: false` and a shared module
  registry per worker — which is why **specs in it never touch the mock registry at all** (no
  `vi.mock`/`doMock`/`unmock`/`doUnmock`): the suite's mocks live
  once in `server-mocks.ts`/`setup.ts`, and per-file copies mint per-file spy instances that cached
  app modules do not share, so assertions watch a spy nothing calls. `isolated` runs the few specs
  that call `vi.resetModules()` (the two provider adapters and the demo memo) under default
  per-file isolation, where the real modules stay real. Both rules are enforced by a
  `meta.spec.ts` guard against the membership list in `src/tests/isolated.ts`.
- DB-backed specs opt in with `beforeEach(resetDb)`; there is no global one, so a pure unit test
  never starts Postgres.
- Two things that will bite: `vi.clearAllMocks()` keeps implementations, so use `resetProviders()`
  in `beforeEach`; and a test that needs a different environment uses `setEnv` from
  `src/tests/support/env.ts` — never its own `vi.mock('$env/dynamic/private', …)` (see the
  projects bullet above) and never `vi.stubEnv`, which cannot reach a virtual module.
- PGlite is single-connection, so a genuine race cannot be reproduced. Write the interleaving out
  instead — claim A, claim B, settle A — and say so in the test.

## Dashboards and Charts

The owner dashboard (`/dashboard/[slug]`) and the public demo dashboard (`/demo/dashboard`) render the
**same** component — `src/lib/components/dashboard/results.svelte` — from the same `DashboardStats`
shape. Change one and you change both; that is the point. The owner's comes from its restaurant's
rows, the demo's from `DEMO_BASELINE` plus `demoHistory()` in `src/lib/server/demo.ts` (generated in
code, never seeded, because the demo purge would eat backdated rows). `demoDashboardStats` in
`src/lib/server/demo-stats.ts` builds it, and the demo restaurant's **own** `/dashboard/{slug}`
calls it too — counted, that page was a row of zeros under a "Live" chip — with its band chip
reading "Demo · sample figures" instead (`restaurant.demo` from the layout load).

**The restaurant is identified once, by `dashboard/[slug]/+layout.svelte`.** Its header band carries
the mark, the name and whether the restaurant is sending; each page below leads with its own work
and never repeats the name. That is also why the layout load returns `logoKey` and `paused` on
`restaurant` — both are true of every tab, and a pause announced only on Results is a pause an owner
meets on Campaigns without warning. A page that needs the _consequence_ of a pause still says it
itself (Results explains that signups keep climbing while clicks will not).

**`/dashboard` itself is the chooser**, not a dashboard: one restaurant redirects straight through,
and an account with several — always an admin, who is an owner of every restaurant there — gets a
card each. It wears the same warm band the restaurant dashboards do, because every card opens
`/dashboard/{slug}`; an admin reading it gets an "Admin view" chip, never the console's grave
palette. Each card draws `brand-mark`, a paused/demo badge, the console's own `sparkline.svelte`
over `restaurantActivity`'s seven local days, and the whole card is the one link. Deliberately **no
setup chips and no second destination** — those are `/admin`'s (§43), and adding them here makes a
second console at a URL owners reach. The demo restaurant shows `—` rather than `0`: its dashboard
is generated, so a counted zero would be a falsehood. `restaurantChoicesFor` in `membership.ts` is
the one fork over "which restaurants does this account reach"; `restaurantsFor` narrows its rows for
the layout's switcher rather than running a second query. See `docs/decisions.md` §46.

- `src/lib/dashboard/` is **shared and framework-free** — `series.ts` (calendar buckets, ranges,
  deltas, axis helpers), `review-chart.ts`, `stats.ts` (the contract both loads fill). It must not
  import from `$lib/server`; the server module depends on `stats.ts` and not the reverse.
- `src/lib/wall-clock.ts` is a second shared framework-free module, and the **one place that
  hands a timezone to Intl** — it sanitizes an unusable stored zone to UTC and caches the
  formatters. Render a restaurant-zone date through its `zonedDateFormat`, never a raw
  `Intl.DateTimeFormat`; the wall-clock _parsers_ stay in `$lib/server/time.ts`. See
  `docs/decisions.md` §21 for the timezone and DST policy.
- `src/lib/sms.ts` is the third, and the **one place that counts septets** — the GSM-7 fold,
  `SMS_LIMIT`, `STOP_NOTICE`, `septets`, `segments`, `clamp`. It is shared because the broadcast
  composer counts a message's budget in the browser as the owner types and the send counts it again
  on the server; two implementations of "does this fit in one segment?" is how a composer promises
  one and the bill says two. The message _templates_ stay in `$lib/server/sms/templates/`.
- `src/lib/monogram.ts` is the fourth: `monogramLetter`, the initial a restaurant without a logo is
  shown under — on the signup page and the demo's stand-in ordering page
  (`src/lib/components/guest/brand-mark.svelte`, the one component they all render the mark
  through) and in every guest email (server templates). One module because the owner is told the
  two match, and two implementations of "which letter" is how they would stop matching. The
  dashboard's own header band and the settings page's "where it appears" panel render
  `brand-mark.svelte` as well, deliberately: the owner is being shown the guest's mark, so it has
  to _be_ the guest's mark. A logo there is fitted in its own proportions, never cropped, on a small
  ticket stub (`docs/decisions.md` §57); the circle and ring are the monogram's alone, and the
  settings page's email preview passes `framed={false}` because mail cannot draw the stub.
  Size it with the `size` prop, never a `size-*` class through `class`, which would square it again.
- `src/lib/guest-name.ts` is the fifth: `firstName`, the word a guest is _greeted_ by. Signup
  collects a full name and `customer.name` stores it as typed; every template and page that speaks
  to the guest takes the first word through this one function, and every surface that speaks about
  them (customer lists, exports) shows the whole name.
- `src/lib/redemption.ts` is the sixth: the three redemption modes, their labels, and
  `redeemsOnline`/`redeemsInStore`, read by the admin form's select, the setup gap, the offer page
  and the dashboard alike. `src/lib/redeem-window.ts` is the seventh: the offer page's ten-minute
  window as pure functions of numbers — `REDEEM_WINDOW_MS`, the `LiveAnchor` that maps a server-sent
  _age_ onto the device clock, `isLive`, `remainingMs`, `countdown` — so the boundary is unit-tested
  where the component cannot be.
- A `meta.spec.ts` guard fails the suite if any of these seven modules imports `$lib/server`.
- `src/lib/server/dashboard-history.ts` supplies one point per **local** day, in the restaurant's own
  timezone. `HISTORY_DAYS` is the longest range twice over, so every window has one to compare
  against; the bucketing is client-side, so changing the range costs no query. Anything filling a
  `DashboardHistory` owes **`HISTORY_DAYS + 1`** days — `today - HISTORY_DAYS` _inclusive_, the day
  the longest comparison opens on. One day short and a tile silently loses its percentage, which is
  exactly how it shipped once (decisions.md §16).
- The dashboard reports **signups, an engagement tile per door the restaurant has, its rate, and
  Google reviews** — nothing else. `stats.redemption` decides the doors: link clicks for an online
  door, in-store redemptions for an in-store door, both for `both`, so an online restaurant keeps
  its four tiles and one with both doors gets five. Check amounts and estimated revenue left with
  the tracked-ordering-link pivot (`src/lib/server/avg-check.ts` went with them, superseding
  `docs/decisions.md` §28): the engagement signals are `offer.clickedAt`, first click wins, and
  `offer.redeemedAt`, written once (§50). Each engagement tile is the sum of its chart's bars, and
  the campaigns list's `issued`/`clicked`/`redeemed`/`used`/`rate` must agree with the page each
  row opens — all of them come from `campaign-stats.ts`, scoped to one campaign, and `rate` is
  `used / issued` there so a counter restaurant's rate is not stuck at zero.
- The range control scopes **the whole results block**, which is why it sits above the tiles rather
  than between them and the charts. The tiles' big numbers are all-time; their deltas, their
  sparklines and both charts follow the selected range.
- **Signups by source** is `stats.sources`: a row per source (the tables first, then each partner
  code) as daily series by **local signup day** over the history window, filled by
  `signupSources` in `partners.ts` and summed in `results.svelte` with the signups tile buckets, so
  the range control scopes it with no query. It is `[]` unless the restaurant has a partner, and the
  demo always sends `[]`. A table, not a chart, because the ramp is one hue (§16).
- `src/lib/components/dashboard/sparkline.svelte` is the tile-sized drawing — a fixed 100×32 box
  stretched with `preserveAspectRatio="none"`, which is why its bars are plain rects (a rounded
  corner would stretch to an ellipse) and its line carries `vector-effect="non-scaling-stroke"`. It
  is `aria-hidden` with no hit target on purpose: every value in it is already stated by the tile's
  text and reachable in the chart's `View as table`, and a third rendering that only a mouse could
  read would be the one nobody could. `$props.id()` and not a random string for the gradient id —
  a random one changes at hydration, leaving `url(#…)` pointing at nothing. A tile whose number is
  a _ratio_ takes `meter` instead: a rate has no daily series, so it gets a bar of itself.
- `stat-tile.svelte` and `trend-card.svelte` are also what the automation pages draw their numbers
  with (`automation-detail.svelte`), so a campaign's figures and the restaurant's wear one shape.
  Each tile takes a `color` from the chart ramp and its matching chart takes the same slot — that
  pairing is the only thing tying a tile to the chart under it, so keep them in step.
- Charts are **shadcn-svelte `chart`** over **`layerchart`**. `d3-scale` is deliberately not imported
  — `BarChart` builds its own band scale — and it is only a transitive dependency, with no types.
- **Read `docs/decisions.md` §16 before touching chart colours.** `--chart-1`..`--chart-5` are
  shadcn-svelte's `amber` theme (the Tailwind amber ramp), but **deliberately not the values the
  registry ships**: it publishes one set for both modes, and three of those ten slots fail WCAG on
  our surfaces. Light runs amber-600→950, dark runs amber-300→700, so every slot clears 3:1 against
  both `--card` and `--background` in its own mode. Do not "fix" the split by copying the registry
  back in, and re-check the numbers after any CLI `init`/theme update — light `--chart-1` has only a
  1% margin. Contrast is _computed_, never eyeballed. The ramp is one hue, so it will not carry a
  second categorical series without a colour from outside amber — validate any pairing rather than
  assuming two named slots are distinct.

## Sending

Anything that fans a campaign out to a list goes through `src/lib/server/fan-out.ts`, not beside
it. The engine owns the run lifecycle — resume, claim, pace, rate-limit refund, and closing a run
only once the ledger says it is drained — and callers supply four things: who is still due, what
offer to issue, what email to build, and whether the run may still send.

The engine fans out on **both channels**: a caller supplies a builder per channel (`email`, `sms`)
and the presence of a builder is that channel being on, derived from the campaign's `channels`.
Everything the run lifecycle owns is unchanged and now spans two channels — see `docs/decisions.md`
§18 for the three rules SMS needed that email did not (budget charged before the claim, 21610 and
unusable numbers settled `skipped`).

`broadcast-drain.ts` and `birthdays.ts` are the two callers. **Do not write a third fan-out by
hand.** The birthday job was written that way first and reproduced five bugs the drain had already
solved, every one of them in the run lifecycle; `docs/decisions.md` §18 lists them. Run _selection_
is the part that legitimately differs and stays with each caller.

## Email templates

Every email is built from the helpers in `src/lib/server/email/templates/layout.ts` — `emailShell`
plus `heading`, `paragraph`, `note`, `offerTicket`, `codeBlock`, `button`, `detailRows` — and a
template should not carry its own `style=` strings: the shell is inline styles and tables because
that is all mail clients honour, and `PALETTE` there is a hand-copied hex version of the app's oklch
tokens, so the look lives in one file. `paragraph`/`detailRows` take **already-escaped** markup;
everything else escapes its text. Guest templates take an optional `logoUrl` and pass it to the
shell; it is built by `logoUrl(origin, { slug, logoKey })` in `src/lib/server/logos.ts` as
`/{slug}/logo` on the **request origin** — never `SITE_URL`, and never the `/logos/<key>` URL the
pages use, because mail outlives the object and that route serves the _current_ logo — and a
restaurant without a logo gets an HTML monogram rather than a placeholder image. Platform mail
passes `platform: true` (wordmark only, no "Powered by"). The
reasons are in `docs/decisions.md` §37; `templates.spec.ts` keeps its guest fixtures logo-less so
the "no raw `<img`" escaping proof stays clean, with the logo cases in their own describe.

## Pitch deck

`/pitch` is a static deck (no server load) personalised by `?for=<slug>`. Three files divide the
work: `src/lib/components/pitch/prospects.ts` holds the prospect profiles — static, client-safe,
**public business facts only** (ratings, review counts, what is on the street); nothing a prospect
told us in confidence and no contact details, because the page is reachable by link.
`deck.ts` is the slide list and the one conditional (`when`) — it imports no component, which is
what lets `deck.spec.ts` pin the order and `prospects.spec.ts` pin the data's shape in a suite that
never renders a `.svelte` file. `slides.ts` is the only module that imports slide components and
attaches them by id; the `Record<SlideId, Component>` there is what makes a slide added to `DECK`
without a component a type error. Two rules from getting it wrong: slide **labels must be unique**
(`pitch-controls.svelte` keys its dots by label), and every statistic on a slide carries its
source in a code comment beside the number — vendor figures with no traceable study stay out.
Prospect-aware slides declare their props as _optional_; a required prop makes the component
unassignable to the plain `Component` type the registry uses.
The QR codes on the pieces slide are real: `uqr` renders `/{restaurantSlug}/vip` in the browser
with the same colours as `$lib/server/qr.ts` (which a client component cannot import), so a profile
carries the **provisioned restaurant slug** as well as its `?for=` key — the two are different
things, and a wrong one prints a code that opens a 404.

`PROSPECTS` currently ships **empty**; the machinery stays because the next prospect needs it, and
the specs prove the shape rules against a **local fixture** rather than the map — a loop over an
empty map passes vacuously, which is a rule that has stopped working with nobody hearing about it.

Two more things carry the deck's design. `slide-shell.svelte` is the frame every non-bespoke slide
is built in — numbered eyebrow, one heading scale, one lede scale, one gutter, plus a `split`
layout for the slides whose body is a single mock; the opener, the closer and the demo block are
full-bleed and centred and deliberately do **not** use it. And **the deck is one light artefact**:
`+page.svelte` wraps the slides _and the fixed controls_ in `light`, a class `layout.css` declares
alongside `:root` rather than as a second copy of the values, so the deck reads the same whatever
theme the presenter's laptop is in. It briefly alternated cream slides against a forced espresso
band, which flipped the room between light and dark six times in twelve slides; the rhythm is a
`WARM` half-step (`deck.ts`) and the amber demo block instead. `deck.spec.ts` fails on a slide that
forces `dark`. See `docs/decisions.md` §48.

**The copy is checkable, and it goes stale silently.** Reconcile every slide against
`src/lib/components/admin/handbook/` before changing it — the deck claimed offers were "valid 30
days" and single-use "enforced automatically" long after the tracked-links pivot removed both, and
promised a monthly summary email that is still sent by hand. The owner slide draws the **real four
tiles**, sharing its figures with `src/lib/components/landing/results.svelte` so a prospect who
visits the site after the pitch meets the same restaurant, and the ROI slide is the one place in
the product allowed to model a dollar figure — only because it says on its face that it is a model.
Nothing else on the deck may claim revenue.

## Assets

`static/favicon.ico` is rasterized from `src/lib/assets/favicon.svg` — the SVG is the source, the
`.ico` is a build output kept in the repo for the browsers and bookmark clients that request
`/favicon.ico` directly (the layout links the SVG). There is no build step that regenerates it, so
**re-rasterize it whenever the SVG changes**, in the same commit; otherwise the two icons
drift apart and only the SVG one updates.

QR codes have two renderers and they are not interchangeable. `src/lib/server/qr.ts` (`qrSvg`) is
the on-screen one, and leans on the white backing every caller gives it. `src/lib/server/qr-png.ts`
(`qrPng`) is the **download**, encoded byte by byte over uqr's module matrix because no raster
library runs on workerd — **do not "simplify" it by adding one**, and do not share options between
the two: the file carries its own four-module quiet zone precisely because it has no card behind it.
`docs/decisions.md` §33 has the rest. Both surfaces are served the same way, a real response with
`Content-Disposition` rather than a `data:` URI, since Safari ignores `download` on those.

**Every read of an uploaded object goes through `getUpload` in `src/lib/server/uploads.ts`, never
`platform.env.UPLOADS.get` directly.** A preview's database is a Neon branch of production, so its
rows name logo and PDF objects that live only in production's bucket; a preview binds that bucket
a second time as `UPLOADS_FALLBACK` and reads fall through to it on a miss. The binding exists
under `env.preview` alone, is never written to, and is named in no module but `uploads.ts` and
`src/app.d.ts` — two guards in `src/tests/meta.spec.ts` enforce both halves, since Cloudflare has
no read-only R2 binding. Writes are unaffected: they take an explicit bucket and always get
`UPLOADS`. See `docs/decisions.md` §42 before syncing buckets or widening where the fallback is
reachable.

The admin side has a dedicated QR page per restaurant at `/admin/restaurants/[id]/qr`; the
downloads live under `qr/download` because a clicked download link negotiates as HTML and would
otherwise land on the page. That page also owns the **printable table-card PDF**, which is an
_upload_, never generated in the Worker (no PDF library runs on workerd): the page serves an AI
prompt built by `src/lib/server/qr-pdf.ts` and stores the resulting file in `UPLOADS` with the
logo-save discipline. `docs/decisions.md` §41 has the reasoning.

The **download** of that card is the owner's too, at `/dashboard/[slug]/qr/pdf` — the card is
designed for a restaurant and belongs to it, and an owner reprinting one should not have to ask us
for a file we already hold under their name. Only the download crosses over: designing, uploading
and replacing stay admin work, so the owner's results page renders a download or an explanation and
never an upload slot. Both endpoints repeat their own authorization (`requireMembership` for the
owner, the `/admin` hooks guard for the admin) because an endpoint runs no parent load.

**Partner codes** (`docs/decisions.md` §53) are the same code with `?via={key}` on the end, and
`partnerSignupUrl` in `src/lib/server/partners.ts` is the **one place that URL is spelled** — the
QR, the prompt, the page and all four download endpoints call it. A partner is a `partner` row and
a guest's source is `customer.partner_id`, written by the signup action on the **insert only**; the
load hands the form a key only when it names this restaurant's partner, and the action resolves the
posted key again. An unknown key signs the guest up as direct, never a 404. A retired key still
credits its partner. Each code has its own card slot on `partner.qr_pdf_key`, uploaded at
`/admin/restaurants/[id]/qr/partners/[key]` with the restaurant card's store-new, point-row,
delete-old order; the recipe itself is `src/lib/components/admin/card-recipe.svelte`, rendered by
both QR pages. Downloads: `qr/partners/[key]/download` (SVG or PNG) and `qr/partners/[key]/pdf` for
the admin, `/dashboard/[slug]/qr/partners/[key]` (PNG) and `.../pdf` for the owner, whose Campaigns
page lists the live codes read-only (`partner-codes.svelte`).

## Agent Tooling

- You have access to the **Svelte MCP server** — use it for up-to-date Svelte 5 / SvelteKit docs and to validate generated Svelte code.
- You have access to the **shadcn-svelte skills** — use them when adding or working with UI components.
- If either isn't available in your environment, prompt the user to install them before falling back to memory.

## Use Current Docs

Several parts of this stack evolve quickly and training data is often stale — when unsure about an API, check the official docs instead of guessing.

## Git Commits & Branches

- Do **not** add the coding agent as a co-author on commits — no `Co-Authored-By` trailers, "Generated with" lines, or similar AI attribution in commit messages.
- No AI attribution in branch names either — don't prefix branches with `claude/`, `ai/`, `agent/`, or similar. Name branches after the change, e.g. `feat/user-settings` or `fix/session-expiry`.
- The same applies to PR titles and descriptions: describe the change, not the tool that made it.
- Write concise, conventional commit messages describing the change itself.
- Any non-trivial change — features, refactors, anything spanning multiple files or commits — goes on a feature branch with a PR; never push directly to `main`. Only trivial fixes may go to `main`, and only if explicitly asked.
- If you push more changes to a branch after its PR is opened, update the PR description so it still reflects the full change set.

## Keeping This File Updated

Treat AGENTS.md as living documentation. If a change you make invalidates anything here — new commands or scripts, moved directories, changed conventions, added dependencies or bindings — update this file in the same commit. New environment variables belong in `.env.example` instead, which is the single source of truth for them. If you notice something in this file that no longer matches reality, fix it rather than working around it.
