# Overnight refactor log

Branch `refactor/overnight`, from `main` at `370ee52`. A maintainability pass: no new features, no
dependency changes, no schema or migration changes, no changes to stored formats or to URLs and
tokens guests hold. Guest-facing messages were checked to render byte-identically (816 cases, see
"How it was checked").

## At a glance

| Check                     | Baseline (`370ee52`)           | Final                          |
| ------------------------- | ------------------------------ | ------------------------------ |
| `npm test`                | 106 files, 1473 tests, passing | 113 files, 1514 tests, passing |
| `npm run check`           | 0 errors, 0 warnings           | 0 errors, 0 warnings           |
| `npm run check:cron`      | clean                          | clean                          |
| `npm run lint` (Prettier) | clean                          | clean                          |
| `npm run build`           | succeeds                       | succeeds                       |

No tests were failing at baseline. Tests also pass with `--sequence.shuffle.files`.

Lines (tracked `.ts`, `.js`, `.svelte`, `.css`, `.mjs` under `src`, `workers`, `scripts`):

| Scope                  | Before | After                  |
| ---------------------- | ------ | ---------------------- |
| All                    | 63,142 | 61,306 (−1,836)        |
| Source (no specs)      | 40,994 | 39,241 (−1,753, −4.3%) |
| Specs and test support | 21,857 | 21,842 (−15)           |

Spec lines stay flat while the suite grows by 41 tests: shared builders in `src/tests/support/`
replaced per-spec copies. Against `main`: 376 files changed, +8,761 / −10,266, in 293 commits.

Passes: six rounds (about 25 engineer passes of two to four sweeps each, plus coordinator passes
between rounds). The last round found only stale comments, one small helper and one duplicated
type, which is where the loop stopped. See "How the work was done".

## Needs human review

Product, copy or design calls, or changes too large to make unattended:

- **SMS length on Worker Previews.** Specs measure texts against the retired Pages preview host
  (`src/tests/support/sms-fixtures.ts`, `PREVIEW_ORIGIN`). Real Worker Preview hosts are eleven
  characters longer, and there the birthday text runs to 2 segments, the referral reward to 167
  septets and the reminder drops its description. Production is unaffected and Previews send no
  texts. Fixing it means raising the fixture and trimming three templates; the "~35 septets"
  comments in `reminder.ts`, `welcome-offer.ts` and `broadcast-form.ts` are stale with it.
- **`levelDelta` is dead** (`src/lib/dashboard/series.ts`): no production caller since the Lamp
  restyle removed the review tile. The `HISTORY_DAYS + 1` rule (AGENTS.md, decisions, series.ts,
  the demo history generator, the seed) exists only for it. Remove both together, or keep them if
  a review-delta tile is coming back.
- **Pitch deck revenue copy.** The ROI slide models dollar revenue and the sources slide quotes
  "+5–9% revenue per extra star", against the no-revenue-claims rule; "Sales model" uses tracked
  caps outside a printed object.
- **Design calls left alone:** `INK_BUTTON` (ghost + overrides) could become the existing
  `cta-charcoal` variant, but the dark-mode hover changes; `StatusChip` and the admin `Chip` are
  near twins (10% vs 15% alert tint, nowrap); off-scale radii (`rounded-[2rem]` blocks, 1.5rem gift
  ticket, 1rem swatches, `rounded-2xl` library tiles); `guest-outline` keeps an inherited
  `hover:text-foreground`; four hand-built outline doors on guest pages; `/demo/dashboard` shows two
  "Recent activity" cards; the composer's New offer dialog has no Link field; the settings page's
  email preview colours (`#fcf8f3`, `#e5ded3`, `#726158`) no longer match the email `PALETTE`.
- **`sign-in-art.svelte`** hard-codes "expires in ten minutes" against `auth.ts`'s rule that the
  page never writes its own number (passing `expiryMinutes` would print "10").
- **Auth failure path.** "The code could not be sent" in `auth.ts` relies on `getRequestEvent()`
  surviving awaits inside Better Auth; tests stub it, so confirm it on Workers.
- **`rate_limit` is only pruned when someone opens `/demo/dashboard`** (`purgeDemoData`). It belongs
  on a schedule.
- **`offerBlocksSend`** (`sending.ts`) hard-codes which stages need engagement, duplicating
  `STAGES[kind].engagement`; importing `stages.ts` there would be a cycle.
- **Demo retention wording.** The demo hub (`retentionDays: DEMO_OFFER_DAYS`) and the admin tile
  ("purged after 7 days") say 7 days, but the purge deletes after `DEMO_PURGE_DAYS` = 8 and only
  when someone opens `/demo/dashboard`. A privacy statement that understates retention.
- **Copy mismatches:** the email's HTML offer ticket always says "Use code at checkout" while its
  text version says "Code for staff" for an in-store-only restaurant (`offerTicket` in
  `email/templates/layout.ts`); the pitch "How it works" slide says "There is no offer page to
  visit" though `/go/{token}` exists; the gift ticket's staff screen may have been meant to show the
  promo code.
- **`toggleReminderText` / `toggleReviewText`** (`automation-routes.ts`) refuse a type without that
  stage before calling `resolve`, against the file's resolve-first rule. Nothing is written and the
  message is fixed text; folding the check into `textSwitch` would restore the rule.
- **A resumed referral-reward run** whose text waited on the budget is charged for both legs, one
  unit more than it spends. Harmless (the budget is a ceiling).
- **Small deliberate behaviour changes to confirm** (all in "Bugs fixed" or "Behaviour changes"):
  the admin table-card PDF's new filename, the offer library's add dialog no longer resetting the
  page's `form`, sign-in redirects keeping the query string, the signups tile's "last 7 days" now
  meaning the restaurant's last seven local days, the partner form no longer echoing typed values
  after a refusal (its dialog keeps its own fields).
- **Not done, judged not worth it:** typing the route factories' restaurant as a parsed
  `Redemption` to drop three `modeOf` calls (twenty spec call sites); a helper for the three
  contact/login rate limits; a `$tests` import alias and a `makeOwner` spec helper (would touch
  every spec); splitting `broadcast-editor.svelte` (~630 lines; the Send card shares its state) or
  `broadcasts.ts` (the offer library and broadcasts); a shared ordering-URL rule for the admin
  and owner forms (their wording differs on purpose).

## Breaking changes

All internal; every call site was updated. Grouped by module.

**Sending and messages**

- `ledger.ts`: `claimMessage` → `claimScheduledMessage`, `MessageClaim` → `ScheduledClaim`,
  `claimBroadcastMessage` → `claimRunMessage`, `BroadcastClaim` → `RunClaim`. `Channel` and
  `MessageKind` are exported here (removed from `retries.ts`). `calledProvider` removed.
- `sms/limits.ts`: `consumeSignupSmsBudget` returns `true | SmsRefusal` (`'exhausted' | 'abuse'`);
  `SignupSmsRefusal` removed, `SmsRefusal` moved here from `delivery.ts`.
- `stages.ts`: `windows()` and `STAGE_CAMPAIGN_TYPES` removed (a stage's `window` and `follows`
  live in its `STAGES` record); `INVITE_HOURS` unexported; `AGE_OUT_BAND_HOURS` added.
  `dueFor(kind, now, pass)` and `dueRewards(now, pass)` lost their unused `limit`.
- `pass.ts`: `Pass.mails()`, `Pass.texts(restaurantId?)` and `owedThisPass()` added.
- `offer-items.ts`: `issueOffer` private; `issueOrAdopt(target, items, existing)` issues or adopts
  for both the welcome and the fan-out.
- `fan-out.ts`: `ensureOffer` private; `emptyFanOut()` added; `FanOutOptions.gapMs` optional,
  `stopCheckEvery` gone; `FanOutSpec.message(issued)` (was `(recipient, issued)`).
- `broadcasts.ts` / `broadcast-drain.ts`: `campaignsNeedingDrain`, `promoteScheduled` and
  `repairCrashedCancels` (now internal) moved to `broadcast-drain.ts`, rows carry
  `run: LiveRun | null`; `ensureRun` returns `LiveRun` (`{ id, startedAt }`); `owedOn` →
  `owedByRun(restaurantId, run, channels)`, `audienceWhere` private; `startBroadcast(restaurantId,
campaignId, scheduledFor = null)`; `claimDailyRun` moved to `daily-run.ts`; `emptyBroadcast` and
  `LibraryOffer` exported; `MAX_RECIPIENTS_PER_RUN`, `countRemainingRecipients`, `AudienceOptions`
  internal; the drain's `BATCH*`, `GAP_MS` removed and `MAX_RUNS_PER_TICK`, `DRAIN_DEADLINE_MS`
  unexported; `DrainSummary` extends `FanOutResult`.
- `broadcast-form.ts`: `parseBroadcastForm` no longer parses a schedule (the save form never posts
  one) or returns `values`; `BroadcastFormValues`, `ParsedBroadcastForm` removed.
- `retries.ts`: `broadcastStopped` (from `broadcasts.ts`) → `sendStopped`; `RESENDABLE_*` private.
- `birthdays.ts`: `runBirthdays` lost its unused `deadlineMs`; `BIRTHDAY_*` unexported. Also
  unexported: `SEQUENCE_BUDGET`, `SEQUENCE_DEADLINE_MS`, `REWARD_PAGE`, `REWARD_LOOKBACK_DAYS`, the
  `BROADCAST_PER_MINUTE*` constants.
- Email templates: `layout.ts` lost `textFooter`, `emailShell`, `PLATFORM_INK`, `LAMP`, `FONT_*`
  and `PALETTE.amberTint`, and gained `guestEmail`, `platformShell`, `contactLink`,
  `GuestLetterhead`. Offer wording moved to `offer-copy.ts` as `offerBlock` / `offerSetBlock`
  (replacing `offerCta`, `offerSetCta`, `offerTextLines`, `offerSetTextLines`); `OfferEmailData`
  removed; `codeBlock`'s label and the tickets' ink are required.
- SMS templates: `textMessage(label, parts)` in `text-message.ts`; one `OfferSmsData`;
  `ReminderSmsData` removed; `$lib/sms` `offerTail` → `smsTail(url?, code?)`, which includes the
  STOP notice.
- `automation-preview.ts`: `previewAutomation(rest, type, found, origin)` takes the resolved
  restaurant, is synchronous and never null; `previewMessage` exported.
- `automations.ts` / `automation-routes.ts`: `SeedOffer` merged into `OfferValues`;
  `MAX_WELCOME_OFFERS` removed; `AUTOMATION_COPY` unexported; `hasRoom` added.
- `sending.ts`: `inReferralProgrammeRow(status: string | null, cust)`; `owedOn(channels, noRowOn)`
  added (the per-channel "eligible and not yet reached" rule).
- `referrals.ts`: `programmeRewardCap()` added; `messages.ts`: `senderLetterhead` added;
  `use-rule.ts`: `welcomeOfferJoin` added; `automation-preview.ts`: `SAMPLE_GUEST` exported.
- `automations.ts`: `upsertAutomation` no longer takes `values.name`; `offer-list.ts`:
  `OFFER_FILTERS` private; `email/templates/layout.ts`: `quoteBlock` label required.
- `time.ts`: `formatOfferDate` → `formatDate`; `dateInZone` removed (`todayInZone(...).date`).
- `codes.ts`: `generateOfferToken` → `generateToken` (it also mints unsubscribe tokens).

**Server, routes and admin**

- `membership.ts`: `requireMembership(event)` reads `params.slug` itself and returns a parsed
  `redemption`; `ownerAccount(event)` added; `isMember` removed, `membershipsFor` folded into
  `restaurantChoicesFor`.
- `admin-routes.ts`: `restaurantFromParams` returns the whole row (parsed `redemption`);
  `adminAccount`, `partnerFromParams`, `restaurantCsv` added (`assertExportable`,
  `exportFilename` removed).
- `redirect.ts`: `loginUrlFor` takes only a `URL`.
- `uploads.ts`: `getUpload(platform, ...)` (was `env`); `putUpload`, `deleteUpload`,
  `replaceUpload`, `removeUpload`, `uploadResponse`, `Upload` added; `logos.ts` lost `putLogo` /
  `deleteLogo`, `qr-pdf.ts` lost `putQrPdf` / `deleteQrPdf` / `setPartnerPdf` and gained
  `uploadCardPdf`, `removeCardPdf`, `restaurantCard`, `partnerCard`; `qrPdfPrompt` returns
  `string | null`.
- New `qr-files.ts`: `signupQrFile`, `qrFormat`, `cardPdfFile`.
- `partners.ts`: `partnerSignupPath` folded into `partnerSignupUrl`; `requirePartner` added;
  `DIRECT_SOURCE` moved to `$lib/constants`; the restaurant URL builder is now
  `$lib/guest-links` `signupUrl`.
- `places.ts`: `reviewUrlForPlace` private; `placesLookupAllowed` added.
- `dashboard-history.ts`: `FETCH_DAYS` private; `historyStart()` and `offersByDay` exported.
- `restaurantActivity` / `EMPTY_ACTIVITY` moved from `setup-state.ts` to `restaurant-activity.ts`;
  `paging.ts` `Paged.pageCount` removed; `DashboardStats.signupsThisWeek` and
  `DEMO_BASELINE.signupsThisWeek` removed.
- `dashboard-stats.ts`: `ownerStats` private (use `dashboardStats`); `DEMO_BASELINE` and
  `demoHistory` moved from `demo.ts` to `demo-stats.ts`; `demoVisit(cookies)` added.
- `use-rule.ts`: `usedWhere` private; `useRate` added.
- `validation.ts`: `formText`, `isForeignKeyViolation` added; `SLUG_RE`, `SLUG_MIN_LENGTH`,
  `PROMO_CODE_RE`, `RESERVED_SLUGS` unexported (`SLUG_MAX_LENGTH` lives in `$lib/slugify`).
- `offer-doors.ts`: refusal wording private; the `limited` outcome is `{ kind, message }`.
- `csv.ts`: `csvLocalDate` removed. `restaurant-form.ts`: `values` echo, `RestaurantFormValues`,
  `RestaurantSettingsValues` removed; `restaurant-form-sections.ts` deleted.
- `auth.ts` / `app.d.ts`: `Session`, `Role` and `App.Locals.session` removed; `src/lib/index.ts`
  deleted.
- `db/schema.ts` exports `Restaurant` (was in `demo.ts`).
- New modules: `log.ts` (`logError`), `cron.ts` (`runCronJob`), `email-subscription.ts`,
  `daily-run.ts`.

**Shared modules and UI**

- New `$lib/format.ts`: `formatCount`, `formatPercent`, `countOf`, `listAnd`, `listOr`.
- `$lib/guest-links`: `signupPath`, `signupUrl`, `UNSUBSCRIBE_PATH`. `$lib/utils`: `hostOf`. `$lib/wall-clock`:
  `HOUR_MS`, `DAY_MS`. `$lib/constants`: `DIRECT_SOURCE`, `CONTACT_MESSAGE_MAX`.
- `$lib/offer-text`: `giftWord` removed; `joinOffers(descriptions)` takes one argument.
- `$lib/dashboard/series`: `keyFormat` removed, `dayFormat` takes day strings, `toDayMap` private.
- Components moved: `header.svelte` → `header/header.svelte` (plus `mobile-menu`,
  `account-avatar`, `menus.ts`); `landing/fake-qr.svelte` → `pitch/fake-qr.svelte`;
  `landing/table-card.svelte` deleted.
- New components: `guest/guest-masthead`, `broadcasts/library-offer-dialog`,
  `broadcasts/status-chip`, `admin/qr-code-panel`, `admin/tab-rail`, `admin/empty-card`,
  `admin/handbook/topic`, `dashboard/settings-section`, `restaurant-switcher`, `pitch/bullet`;
  action `$lib/actions/scroll-spy`; `landing/sections.ts`.
- Button variant `guest-outline` added; the `cta*` variants and `guest` size rely on the base
  `rounded-xl`.
- Props removed: `StatTile` `deltaKind`, `deltaFormat`; `TrendCard` `axisFormat`, `minMax`,
  `format`; `Sparkline` `class`; `BrandMark` `src` and sizes `lg`/`2xl` (`size` required);
  `GiftTicket` `footer`; `GuestSearch` `label`; `CopyButton` `noun`, `label`; `Seo` `ogImage`;
  `BigStat` `note`, `size`; `RestaurantFields` `seedsBirthdayOffer`, `currentLogoKey`;
  `SignupPreview` `logoKey`; `SetupGaps` `full`/`compact` (`variant` required); `MarkTile` `sm`;
  `backLabel`; `AutomationDetail` / `OfferSet` `plural`; `BroadcastStatus` `showCounts`; `Chip`'s
  attribute pass-through. Made required: `AlwaysOn` `paused`, `redemption`; `BroadcastList`
  `paused`; `AutomationDetail` `referral`; eight `GiftTicket` props; `EmailPreview` `class` (callers
  add their own frame). `CopyButton` gained optional `what`, `variant`, `size`, `class`; new
  `dashboard/segmented.svelte`.
- Page data: the owner pages under `/dashboard/[slug]` read `restaurant` from the layout (the
  results page drops `restaurantName`, `timezone`, `slug`, `paused`; settings drops
  `restaurantName`, `slug`, `logoKey`; `listPageData` drops `pausedAt`/`paused`, `editorPageData`
  `restaurantName`, `automationPageData` `paused`, `plural`, `type`, `timezone`); the vip load drops
  `restaurant.slug`; the demo ordering page drops `demoSlug`; the admin `[id]` child pages read `restaurant` from the layout; the demo
  pages carry `progress`. Removed: `SLIDE_IDS`, `DemoStep.act` / `.role`, `CHIP_QUIET`,
  `CHIP_LIVE`, `HANDBOOK_ACTIVE`, the sidebar colour tokens.

**Tests**

- New support helpers: `thrown.ts`, `pacing.ts` (`unpaced`), `rate-limit.ts`, `requests.ts`
  (`formOf`, `formEvent`), `sms-fixtures.ts`; `seed.ts` gains `makeWelcomedOffer`,
  `makeSignupRestaurant`, `makeReviewReading`; `db.ts` gains `findRow`, `stampsOf`.
- `signUpAs` lost its unused third argument; `TestDb` and `SignedSvix` are no longer exported.
- `scripts/` is now type-checked by `npm run check`.

## Bugs found

**Fixed**

- The hourly sequence planned a text leg (2 units) for a guest who never agreed to texts, weighing
  it against the budget and possibly stopping a stage early. Pre-existing; test added.
- Referral rewards were priced on every channel the programme uses rather than the channels the
  referrer can receive (an email-only referrer cost 4 units, not 2, and could be deferred as
  unaffordable). Pre-existing; test added.
- The signups tile's "N joined in the last 7 days" was a separate rolling 168-hour count that
  could disagree with the chart and the chooser; on the demo it was a fixed 9 beside a generated
  week. It is now the sum of the last seven local days of the history the page already has.
- Operator alert: the hourly job's outage email said "Reminders and review requests are not going
  out" though the job also sends referral invites and rewards.
- `deleteTemplate` caught every error and returned false, so a database outage told the owner
  "That offer is attached to a one-time campaign". It now refuses only a foreign-key violation
  (23503 and RESTRICT's 23001) and rethrows anything else.
- Admin restaurant forms stored any Google review link as typed, and every `/review/{token}`
  redirects to it; a link that is present must now be an absolute http(s) URL.
- The admin's table card downloaded as `{slug}-signup-qr.pdf`, the owner's as
  `{slug}-table-card.pdf`; both are now `table-card.pdf`.
- A 29 February birthday showed as "Mar 1" on the admin Customers page (the label was built in
  2001).
- An offers search matching nobody said "No offers issued yet"; it now says no guest matches (and
  says nothing matches the search and filter when both are set) with a way back.
- `/unsubscribe` and `/resubscribe` had no error page, so a failure showed CustomersFly's own
  chrome; they now use the guest error page like `/vip` and `/go`.
- The 90-day signups chart groups by week but its title and caption said "day".
- On the signup page a server refusal about the birthday did not mark the field invalid.
- On `/go`, a refused online door rendered with the refused gift folded and only selected it
  after hydration.
- The owner settings ink swatches drew the initial with `charAt(0)`, disagreeing with the
  monogram guests see for names starting with punctuation.
- The Places lookup endpoints returned a 500 on a malformed request body.
- The admin "Find on Google" label pointed at an input id that did not exist, so the lookup field
  had no label.
- The dashboard's range and sort controls un-highlighted the active option on a second tap.
- Without JavaScript, a consent refusal on the signup page did not mark the checkbox invalid.
- `/demo/messages` showed the walkthrough one step behind for a visitor who had used their gift.
- The birthday text audience read "1 guest have"; the automation page said "Switch them on below"
  of switches above it.
- `demo.ts` hard-coded the contact address instead of `CONTACT_EMAIL`.
- `wall-clock.ts` held a raw NUL byte (git and grep treated it as binary).
- The seed logged "5 offers" for 7 and named a nonexistent `SEED_OWNER` variable.
- The functional spec and handbook said broadcasts on both channels pace at 50 a minute; the code
  does 45.
- Tests: the `/go`, `/r` and `/review` specs' catch swallowed their own "did not redirect" guard;
  the job-health spec read the first `job_run` row, not the named job's; a `*.svelte.spec` file
  would have been skipped silently; an offer-doors case never checked the second offer; the
  guest-ink contrast spec measured against pre-redesign colours.
- Docs: the handbook and functional spec said reminders follow only welcome and birthday offers
  (they also follow the referral reward); `decisions.md` put the lamp at 1.3:1 on a card (1.5:1).

**Not fixed** (see "Needs human review"): the Worker Preview SMS length, `rate_limit` pruning,
the auth failure path on Workers, the `sign-in-art` expiry copy, the demo dashboard's duplicate
activity card, the pitch deck's revenue copy, the demo retention wording, the offer ticket's
checkout wording.

## Behaviour changes (small, deliberate)

Beyond the bug fixes: QR and card downloads send `cache-control: private, no-store`; the admin
card's missing-file message says "The card…"; counts in the aged-out alert and elsewhere are
grouped ("1,204"); sign-in redirects keep the page's query string (action markers still
stripped); a file posted where text is expected reads as empty rather than "[object File]"; the
offer library's add dialog shows a spinner and reports errors inside the dialog; the "Send at"
field no longer duplicates the posted value; `ledger.ts` and `job-health.ts` log the error
message rather than the error object. `docs/functional-spec.md` records the user-visible ones.

## Summary of changes by area

**Sending engine** (`delivery`, `ledger`, `fan-out`, `sequence`, `stages`, `pass`, `retries`,
`referral-rewards`, `birthdays`, `broadcast-drain`, `job-health`, cron). Each follow-up stage's
window and campaigns live in its `STAGES` record; the "still owed on a channel this pass can
send" predicate is written once in `pass.ts` for stages and rewards; the retry claim uses the
same superseded-sibling SQL as the failed-sends list; the three cron endpoints are thin wrappers
over `runCronJob` (guards, heartbeat, watch ring, summary log); the drain owns its own queries
and sizes batches with `broadcastPerMinute`; the Resend gap is the fan-out default; birthdays
choose their offer with the same `firstActiveOfferId` rule as rewards; the welcome and the
fan-out issue or adopt an offer through one `issueOrAdopt`; one `logError` replaces thirty-odd
hand-formatted log lines.

**Messages and templates.** `guestEmail` builds every guest email's shell, footer and headers;
`offerBlock` / `offerSetBlock` replace five copies of the ticket, sentence, button and text
lines; `textMessage` and `smsTail` replace the segment warning and the code, link and STOP ending
copied into seven SMS templates (and the composer's preview);
`senderLetterhead` is shared by `compose` and the resubscribe confirmation; the owner's previews
and the demo's message page compose through one `previewMessage`.

**Campaigns** (broadcasts, automations, offer library). `broadcasts.ts` has one summary path for
list and detail, one library-template lookup, and a predicate (`owedByRun`) shared by the drain
batch and the progress count; the automation page renders the restaurant it already resolved
(one fewer round trip) and derives its switches and follow-ups from the policy and stage
records; `hasRoom` is the one set-size rule; one `useRate` for every used/issued figure;
`library-offer-dialog` and `status-chip` replace UI twins.

**Guest flows.** `email-subscription.ts` owns unsubscribe and resubscribe; the offer-door
refusals carry their own messages; `guest-masthead` and the `guest-outline` variant replace
four and five copies; the signup page path is spelled once (`signupPath` / `signupUrl`).

**Dashboards and demo.** One query per door in the history and activity reads (with a new
`ownerActivity` spec); the demo baseline lives with its overlay; `demoProgress` / `STEPS_DONE`
is the one progress rule; `demoVisit` replaces four copies of the visitor lookup; chart and tile
options nobody passed are gone; the owner pages read the restaurant from their layout instead of
re-returning it; one `Segmented` control serves the range picker and the chooser's sort.

**Admin, QR and uploads.** "Store the new file, point the row, delete the old one" is
`replaceUpload` / `removeUpload`; all eight QR and card downloads go through `qr-files.ts`;
`restaurantFromParams` / `partnerFromParams` / `requirePartner` replace per-route lookups;
`restaurantCsv` makes each export one expression; `qr-code-panel`, `tab-rail`, `empty-card`,
`restaurant-switcher`, `settings-section` and the handbook `Topic` replace repeated markup;
`restaurant-form-sections.ts` (mostly unread) is gone.

**Platform and auth.** The hook's two guards are one path through `adminAccount` /
`ownerAccount`; `requireMembership` does the owner check and parses the doors once; the settings
page writes its owner columns through one typed `saveField`; `formText` reads every form field;
the header is split into `header/` with shared menus; `LANDING_SECTIONS` feeds header and footer.

**Cross-cutting helpers.** `$lib/format` (`formatCount`, `formatPercent`, `countOf`, `listAnd`,
`listOr`) replaces 25 hand-built number formatters and hand-written plurals; `HOUR_MS` /
`DAY_MS`, `DIRECT_SOURCE`, `CONTACT_MESSAGE_MAX`, `generateToken`, `Restaurant` in the schema.

**Tests and tooling.** About fifteen per-spec copies of "restaurant, welcome, guest, offer"
became `makeWelcomedOffer`; hand-built `FormData` fakes became `formOf` / `formEvent` over a real
`Request`; twelve inline `setTimeout` stubs became `unpaced()`; raw `rate_limit` SQL became
helpers; `thrownBy` is used everywhere; new specs cover `refreshReviewCounts`, `ownerActivity`,
the login action, `runCronJob`, `formText`, `isForeignKeyViolation` and `$lib/format`. Dead
production code found through specs was deleted with its tests; no assertion was weakened (one
`toEqual` became `toMatchObject` because the result gained a field; several became stricter).

**Docs.** AGENTS.md names the new helpers and modules and lists `format.ts`, `slugify.ts` and
`guest-accent.ts` among the guarded shared modules; the functional spec, provisioning guide,
handbook and decisions are brought in line with the behaviour changes above.

## How the work was done

- **Round 1, by feature** (six engineers in parallel worktrees: sending, campaigns, guest,
  dashboards, admin, platform), two to three passes each, merged by the coordinator.
- **Coordinator pass** on what no single area could own: `logError`, `$lib/format`,
  `formText`, `signupPath`, `thrownBy`, `generateToken`, `DIRECT_SOURCE`, the `Restaurant` type,
  the contact limit, the automation preview's extra query.
- **Round 2, by layer** (five engineers: send machinery, automations, rest of server and routes,
  Svelte UI, specs and tooling) over the merged code, two to three passes each, then coordinator
  follow-ups (`isForeignKeyViolation`, `useRate`, `HOUR_MS`/`DAY_MS`, `LibraryOffer`,
  `previewMessage`).
- **Round 3, review of the whole diff against `main`** (four reviewers: sending, server, UI,
  tests and docs). Found and fixed two regressions the refactor had introduced (the "Send at"
  field's `min` no longer blocking a past time, and a false empty-state message when a search
  and a filter were both set), plus docs and small inconsistencies.
- **Round 4, convergence** (two engineers, whole codebase, server and UI): `issueOrAdopt`,
  `offersByDay`, `SAMPLE_GUEST`, `EmailPreview` reuse, `Segmented`, `monogramLetter` everywhere,
  an unlabelled input, wrong comments.
- **Round 5, by product flow end to end** (guest and sending; owner, admin and platform): the two
  pre-existing budget bugs, `smsTail`, `owedOn`, `welcomeOfferJoin`, the signups tile, owner pages
  reading layout data.
- **Round 6**: a review of rounds 4 and 5 (no regressions; restored one lost test) and slow
  read-throughs of the fifteen largest server files and thirteen largest Svelte files. Only
  comments, snippets for repeated markup, one small helper and one duplicated type were left, so
  the loop stopped there.

**How it was checked:** after every change, tests, `svelte-check`, the cron Worker's `tsc` and
Prettier; the build at each milestone. Every guest message was rendered at `370ee52` and at the
branch head (816 cases: every type, all redemption modes, accent, logo, contact and address
permutations, special characters, production and preview origins) and compared field by field:
identical. Risky markup changes were compared by server-rendering before and after. Every
removed `Number()` around a SQL count was checked by hand, because PGlite returns counts as
numbers while production's neon-http returns bigint strings. Test titles were compared across
the branch (1361 → 1398 `it` blocks at round 3; every removal traced to deleted code or a move).
The `smsTail` change was rechecked over 3,780 inputs across all seven text templates and the
composer's budget: byte-identical.
