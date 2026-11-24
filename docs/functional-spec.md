# Functional specification

Current implemented behavior. [Product](product-spec.md) covers scope; the admin handbook at
`/admin/handbook` covers operation; [decisions](decisions.md) explains non-obvious constraints.

## Guests and signup

Each restaurant is one location with a branded, chrome-free `/{slug}/vip` page and QR code.
Signup requires name, email, a normalised E.164 phone number and consent to email and text.
Birthday is optional, month and day only. Messages greet the guest by the first word of their name.
The page checks every required field at once and says what to fix under each; the server checks again.

Guests are unique by email and by phone within a restaurant. Signup matches email first:

- **New guest:** records consent, issues a welcome offer and attempts the enabled welcome channels.
- **Existing email:** reuses the welcome offer and re-sends email. Updates name and consent,
  clears the local SMS opt-out cache, and fills an unset birthday. Does not change phone or clear
  an email opt-out. No second welcome text.
- **Existing phone only:** updates no customer fields and re-sends to the email on file, without
  revealing which detail matched. No second welcome text. The demo instead replaces the old
  customer when a different email reuses a phone.
- **Email opted out:** writes no customer changes and sends a resubscribe confirmation, unless the
  restaurant is paused. The page says the link is in the inbox only when it was sent. Only the
  tokenised confirmation flow can restore email consent.

An existing guest missing an offer after a partial failure gets one. An unpicked welcome offer
receives newly added gifts on resubmission; a picked offer keeps only its chosen gift. Real
restaurants deliver the offer URL only in messages. Only a new demo signup also receives it on screen.

Partner codes use `?via={key}` on the same signup page. Attribution is recorded only on a new
customer. Unknown keys join as direct; retired keys still credit their partner. Keys cannot change.

Every guest has a personal referral link, `/r/{code}`, which redirects (302) to the same signup page with `?ref={code}`; the link is rate-limited per address. The page greets the friend with the referrer's first name. Attribution
is recorded only on a new customer, so an existing guest is never credited. A guest who joins again under new details is a new guest; the reward limit bounds that. A code from another restaurant or an unknown one joins as direct. A referral beats a
partner code on the same link, and a referred guest counts as having joined at the restaurant.
The demo has no referrals.

## Offers and redemption

An offer has one unguessable `/go/{token}` link. Welcome offers carry up to five ordered gifts;
birthdays use the first active gift in their automation, and one-time offer drops carry one gift.
Each gift snapshots its description, optional promo code and ordering URL. Without its own URL,
the online door uses the restaurant's current ordering URL. Every link a guest is sent on to (a
gift's own link, the ordering site and the Google review link) must be a full http(s) address.
A restaurant may also carry a phone number for orders (E.164, optional, owner-edited beside the
ordering URL): in a mode with an online door it adds a "Call to order" door to every gift. A mode
with an online door needs the ordering URL or the phone: the admin create form, the owner's two
Settings forms and the admin's mode switch each refuse a state with neither. With the phone alone,
a gift without its own link offers the call door only, and the emails word the offer for the call.

Codes are 2-16 letters, digits or dashes, uppercased on save and honoured by the restaurant's POS.
Offers never expire. Retiring a gift stops new issuance without withdrawing issued gifts or their
results. The first online or in-store action selects one gift permanently. The two timestamps
are independently first-write-only; each action writes its timestamp and the pick together.

The admin sets redemption mode, including on later settings saves:

| Mode     | `/go/{token}` behavior                                                                                                                                                    |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Online   | With one gift or an existing pick and no phone, stamps the first click and redirects with 302. Otherwise shows the page: a choice of gifts, or the online and call doors. |
| In store | Shows gifts with a redemption button. A phone number adds nothing here.                                                                                                   |
| Both     | Shows available online, call and in-store buttons.                                                                                                                        |

Hosted-page doors are POSTs. Expanding a gift to see its code does not select it. Online submits
redirect to the ordering site, copying the gift's code to the clipboard on the way (the code also
copies on tap); the call door is a form whose tap opens the phone's dialer and
posts its stamp (without scripts the stamp lands and the printed number is the link): a call sets `called_at` and counts as the first click, so it selects the gift and
is a use wherever a click is (the dashboard and the admin offer list show how many clicks were
calls); the welcome email still offers the link alone; in-store submits ask the guest to confirm they are in front of staff, then show a
ten-minute staff screen with the gift, its code and a countdown, kept awake where the browser
allows, followed by a dated "Enjoyed" stamp. Once the countdown
has run out, a restaurant with a Google review URL also offers a review link through
`/review/{token}`, and a guest the referral programme applies to (below) is offered a "Refer a
friend" button that opens the phone's share sheet, or copies their link where there is none. Repeat redemption and switching to another gift are refused. In `both` mode a guest can use both doors on their pick.
There is no staff login or verification that staff witnessed the tap.

For direct online redirects, HEAD and prefetch requests do not stamp; plain scanner GETs can.
An unknown token or an online-only offer without any usable destination returns 404. Hosted pages
omit an online button when that gift has no destination. Pausing does not disable issued links.

## Messaging

Resend sends email; Twilio sends SMS. Pausing a restaurant suppresses welcome, follow-up, birthday
and broadcast sends while signup still records customers and offers. No welcome catch-up job runs
when the restaurant resumes.

| Stage             | Audience and timing                                                                                | Default channels |
| ----------------- | -------------------------------------------------------------------------------------------------- | ---------------- |
| Welcome           | At signup; email can be re-sent, SMS only for a new customer                                       | Email + SMS      |
| Reminder          | Unused welcome, birthday or referral-reward offer, 4-7 days after issue                            | Email            |
| Referral invite   | Welcome offer of a guest who joined at the restaurant, from an hour after first use, 9am-9pm local | Email + SMS      |
| Review request    | Welcome offer, 1-3 days after first click or redemption; needs a Google review URL                 | Email + SMS      |
| Referral reward   | Within the hour after a referred friend uses their welcome gift                                    | Email + SMS      |
| Birthday          | Matching birthday, from 9am local time; at most once per guest per year                            | Email + SMS      |
| One-time campaign | Audience at run start, sent now or at a scheduled local time                                       | Email            |

The [cron Worker](../workers/cron/README.md) runs the sequence and birthdays hourly and broadcasts
every minute. Referral invites and rewards ride the hourly sequence, ahead of review requests and
reminders. Demo restaurants receive no scheduled follow-ups or birthdays. Sequence sends past
their windows are skipped; missed birthdays are not carried into the next day.

Email uses the restaurant's name, logo (or monogram), reply-to address and postal address
(CustomersFly's address as fallback). Gift emails show the available gifts, each code labelled for the restaurant's doors (at checkout, for a phone order, for staff, or a combination). Each marketing email
says why the guest is getting it (they joined the VIP list) and has an unsubscribe link and
`List-Unsubscribe`, without one-click `List-Unsubscribe-Post`.
`/unsubscribe` and `/resubscribe` show confirmation on GET and change email consent on POST. Like
the other guest pages, they stay chrome-free when they fail.

Email and text opt out independently. STOP is enforced by the shared Twilio Messaging Service
across all restaurants. A new consent submission can clear the local SMS cache, not Twilio's block.
Texts lead with the restaurant name, fit one GSM-7 segment and include a STOP notice. Multiple-gift
texts state the number of choices and omit promo codes. Review texts redirect through `/review/{token}`;
review-link clicks are not measured.

**Refer a friend.** While a restaurant's referral programme is on, a guest who joined at the
restaurant (no partner code; a friend's link counts) is sent a referral invite from an hour after
first using their welcome gift, which on the hourly job is one to two hours. Invites go out only
between 9am and 9pm in the restaurant's timezone; one held overnight goes on the first pass of the
morning. The invite's window closes a day after first use, where the review request's opens, so
no pass sends a guest both. The review request itself is unchanged, for invited guests and
everyone else. Guests who joined through a partner code, and every guest while the programme is
off, get no invite. The invite needs no Google review URL.

When a referred friend uses their welcome gift, the referrer is issued the programme's reward as
an ordinary offer and told by email and text, naming the friend by first name. "Uses" follows
the redemption mode: a click for online, an in-store redemption for in store, either for both.
One reward per friend, up to the programme's limit per referrer (default 5); a reward that could not be issued to an unreachable referrer spends no slot. A visit up to 30
days old still pays once the programme or the restaurant is switched back on. Unused rewards get
the ordinary reminder; rewards are followed by no review request or invite.

### Delivery, limits and retries

Campaign sends use the message ledger; operational emails (login codes, invites, internal alerts,
contact messages and resubscribe confirmations) do not. Scheduled sends claim before calling the
provider. Welcome sends are recorded afterwards. Resend's signed JSON webhook updates delivery,
click, bounce and complaint state; a complaint also opts the guest out of email. There is no SMS
webhook; `sent` means Twilio accepted the request.
A Twilio opt-out response updates the customer's cache: welcome writes no message row, while a
scheduled claim is settled as skipped.

Failed rows require an admin retry. A retry uses the same row and rechecks consent, restaurant and
campaign state, and whether the stage is still appropriate. Only one duplicate failed sibling can
be retried; stopped campaigns cannot. Pending claims left by interrupted sends are swept to failed.
Provider rate limits can release scheduled claims for a later pass; this is not a retry of a failed row.

SMS limits are shared across sending paths, per restaurant and globally:

- A welcome text refused by the daily spend budget is recorded as failed for admin retry.
- Broadcast SMS debt waits for budget to return.
- Sequence SMS debt waits only within its stage window; birthday debt only within that local day.
- Missing credentials, absent consent and signup abuse limits do not create retryable failures.

## Campaigns

Owners and admins use `/dashboard/{slug}/campaigns`. Automation pages show results, message
previews, gifts and channel switches. Welcome gifts can be edited, added up to five, reordered,
retired and restored; the last active gift cannot be retired. Birthdays have a single editable gift.
The referral programme has a single editable reward ("$5 off $15" by default), a reward limit per
guest (1-50) and a funnel of guests invited, friends joined and friends who used their gift.
Results include a per-gift breakdown when more than one gift has been offered.

Welcome is always active. Birthday is switchable and is created active with the welcome wording,
without its code. If a missing birthday campaign is repaired during admin settings save, it is
created as a draft. Birthday sending currently uses only the first active gift. The referral
programme is switchable and is created switched off for every restaurant, with its default reward
ready, including by that repair: the restaurant has to honour the reward, so it is turned on with
each one.
One text switch covers its invite and its rewards.

Each follow-up stage has its own text switch. Enabling it confirms the audience: welcome reaches
future new signups; reminder, review and referral switches can reach guests already inside their
windows on the next pass; birthdays reach guests with a birthday on file. SMS-only campaigns cannot disable
SMS through this switch. Every switch (an automation's on and off, its texts, the admin's pause)
posts the state asked for, so a page gone stale cannot flip one the wrong way.

One-time campaigns are **offer drops** (one tracked offer per recipient) or **announcements**
(no offer). They use plain-text subject/body, optional SMS copy, sending-code previews and an
email-only test send (twenty a day per restaurant). Scheduling uses the restaurant's timezone. The audience is fixed at run
start, includes existing offer holders, and respects each channel's consent. Interrupted runs
resume without re-sending claimed recipients. Sending again requires a new campaign. A library
offer cannot be deleted once a one-time campaign has used it. Stopping prevents further sends
after the next state check, not instantly; delivered messages and links remain. The campaigns tab lists them 25 to a page, newest first. There is a
ten-campaign limit per restaurant per day, charged when a draft is first sent or scheduled, not
when a scheduled time is moved. The composer's Send is enabled only when the campaign
is saved and the form matches it (the send uses the saved row); the owner chooses Send now or
Schedule and confirms against the saved channel, subject or text, offer, time and recipient count.
A scheduled campaign can be stopped. Once started, the campaign page is a read-only record. Pacing targets about 100 guests per minute on one
channel, 45 on both, subject to budgets and provider response.

## Owner dashboard

Accounts with one restaurant go directly to `/dashboard/{slug}`; others get a chooser, where
slugs are shown to admins only. With several restaurants, the band's restaurant name is the
switcher. Results show all-time signups and **welcome-offer** clicks, in-store redemptions and use
rate, each labelled "all time"; the count tiles are tabs choosing the series of one chart. The chooser and
admin restaurant cards count clicks across all offers. Available tiles follow the redemption mode.

- Click-through rate = clicked welcome offers / issued welcome offers. A call counts as a click;
  the clicks tile says how many were calls.
- Redemption rate = redeemed welcome offers / issued welcome offers.
- Offer use rate = welcome offers clicked or redeemed, counted once / issued welcome offers.

Each restaurant's results name one of these as its rate, by its redemption mode (online, in store
or both). The same rule counts "used" everywhere a use is reported: the campaign pages, the
per-offer table, the signups-by-source table and partner codes, and the referral reward. A
restaurant that changed mode keeps its old door's stamps, but they no longer count as uses.

- Net new Google reviews = latest total minus first recorded total, without campaign attribution.

Before the first signup (demo excluded), Results shows the signup code, its downloads and what will
appear instead of tiles and charts, with no range control.

The 7 / 30 / 90 day control scopes tile changes and charts. Ninety-day charts group by week;
shorter ranges group by day. Charts have table alternatives. Restaurants with a partner code, or
with referred signups in the window, also show signups by source for the selected range, with
referrals as their own source.

A recent-activity list shows the last six real events (signups with their source or referrer, offer links
tapped, gifts shown in store, and review counts that moved). It ignores the range control and is
empty for the demo restaurant, whose figures are a generated baseline with the demo's own counted
activity added on the day it happened.

Google reviews are snapshots from scheduled Places lookups for unpaused restaurants with a place
ID and configured key, due when no reading is newer than 20 hours. The first successful reading
is the baseline. Missing readings carry the previous level; a range with no opening baseline is
not charted. Review-link clicks and order revenue are not reported.

Settings edits the ordering URL, the phone for orders, reply-to, logo and guest-page ink (one of
eight colours); in a mode with an online door, the URL can be cleared only while a phone is set,
and the phone only while a URL is. Owners
see redemption mode read-only. Signup QR PNGs and uploaded table-card PDFs are downloadable;
active partner codes and their downloads are read-only on Campaigns.

## Administration and access

Accounts sign in with an emailed six-digit code. There is no public account registration or
password login. The code step can go back to the email step to change the address without a
request; a rate limit is shown as an alert rather than against the address. A code that could not
be sent, and a code tried too often, answer like any other so the form reveals no accounts. Admins are provisioned in the database and reach every restaurant; owners require
a `restaurant_member` row, checked on every dashboard load and action. Invites link to login, and
a reply to one reaches `CONTACT_EMAIL`;
removing membership leaves the account and its other restaurants intact.

The console provides restaurant creation, provisioning settings, owner access, customer/offer
search, failed-send retries, CSV exports, demo leads, QR/PDF uploads and partner management.
Demo leads are listed 25 to a page, with their totals counted over every lead.
A customer or offer search that matches nobody says so and links back to the full list. A phone
number matches by its digits, however it is typed ("(617) 555-1933" finds `+16175551933`).
After creation, admins edit owner fields through Owner view. The slug cannot change. Logo uploads
accept PNG/JPEG/WebP up to 2 MB; table-card PDFs up to 10 MB. Campaign editing uses the owner's URL.
QR and card downloads are private and never cached; a restaurant's card downloads as
`{slug}-table-card.pdf` from either console.

The new-restaurant form checks each step before Continue and all three before Create, naming every
problem beside its field and in a summary; a signup URL the server refuses (reserved or taken)
returns the admin to the first step with the message by that field. Restaurant cards show setup
gaps, activity (VIPs, signups in the last 7 days, clicks) and failed-send counts, listed with
failed sends first, then setup gaps, then the rest, the demo last. Scheduled jobs show last
successful heartbeats. Jobs watch one another; loading `/admin` also checks for outages. Alerts and
recoveries require the production origin, configured email and notification recipients. An alert
names what has stopped: for the hourly sequence, reminders, review requests, referral invites and
referral rewards. A job that never ran is labelled separately and does not alert. A database
outage prevents these checks too. The sequence also reports sends that aged out of their windows.

Customer and offer CSVs exclude the demo and never contain offer or unsubscribe tokens. Offer
export times use the restaurant's timezone; customer and lead timestamps use UTC.

## Public pages

`/` is the landing page for medical practices that have just registered or are about to open: who
it is for, the problem, what they get (a finished website, a Google profile and listings kept
current, a monthly report) and how it works, with `/contact` as its one call to action and no
prices. It is a pitch and a contact path only: nothing else in the app serves practices. The page
wears its own light blue palette, and the header and footer there list its sections and "For
restaurants" in place of the restaurant product's links. Its buttons open `/contact?for=practice`,
which keeps that palette, header and footer around the same form. The restaurant landing page is
at `/restaurants`; the wordmark on every other public page, the sign-in page included, goes
there. The 404 page's "Back to home" goes to `/`.

`/demo` walks through signup, messages, offer use and sample results, tracked by the
`cf_demo_offer` cookie. Welcome messages use real providers when configured; follow-ups are
labelled previews. The demo supports both redemption doors and uses `/demo/ordering` as its
ordering destination. Its dashboard combines sample figures with the visitor's activity.

Signup and sending are rate-limited. Demo customer data is purged about a week after signup;
opted-in sales leads are stored separately and retained, with internal email alerts.
`/contact` serves both audiences. It emails the internal notification list, stores no message and
sends no automatic reply. It reports every missing or invalid field in one answer, with a summary
when there are several.
The demo ends on "Talk to us about your restaurant" (`/contact`).

`/pitch` is a chrome-free, noindex slide deck reached from the admin rail. `?for=<slug>` selects
an optional public-facts profile from `pitch/prospects.ts`.

Google Analytics counts visits to the home page, `/restaurants`, `/demo` and `/contact` only. No
guest page, signed-in screen or other route loads it, and a link away from those four is a full
page load.

`/sitemap.xml` lists the indexable public pages (home, restaurants, demo, contact and the legal
pages) on `SITE_URL`, and `robots.txt` points to it. Restaurant signup pages and noindex pages
are left out; the demo's dashboard, messages and ordering pages are noindex, so search lands on
`/demo`.
