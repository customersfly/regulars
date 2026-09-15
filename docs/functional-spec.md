# CustomersFly Functional Specification

What the system does. See [product-spec.md](product-spec.md) for positioning and
[decisions.md](decisions.md) for why non-obvious things are shaped the way they are.

## Flow

```
Guest scans the VIP QR code and signs up
→ Welcome email and text carrying the offer link (and promo code, if any)
→ Reminder four days later if the offer is still unused
→ Guest taps the link: ordered online, or redeemed in store
→ Review request one to three days after that
→ Owner sees results on the dashboard
```

Each restaurant account is one location. One owner login can hold several restaurants.

## 1. VIP signup

Each restaurant has a branded, chrome-free signup page at `/{slug}/vip` with its own QR code,
available from the admin and owner dashboards. A restaurant can also have **partner codes**: the same
URL with `?via={key}`, one per local business that puts a card in its window. An unknown or retired
key still signs the guest up (retired keys still credit their partner); a guest already on the list
is never credited to a partner.

| Field             | Required | Notes                                                                                   |
| ----------------- | -------- | --------------------------------------------------------------------------------------- |
| Full name         | Yes      | Stored as typed. Messages greet the guest by the first word; lists show the whole name. |
| Email             | Yes      |                                                                                         |
| Phone             | Yes      | Validated to E.164 (US-first) and stored normalised. Used for the welcome text.         |
| Birthday          | No       | Month and day only.                                                                     |
| Marketing consent | Yes      | One checkbox covering email and text; records `emailConsentAt` and `smsConsentAt`.      |

The consent timestamps hold the most recent opt-in; `createdAt` is the first. Ownership of the
address and number is never verified, so a re-submission may only: update the name, refresh consent,
clear an SMS opt-out (Twilio enforces a real STOP regardless), and set a birthday when none is on
record. It may not change the phone or clear an email opt-out.

After submit:

- **New guest**: save, issue their offer, send the welcome email and text, show the confirmation.
- **Existing guest** (matched by email, then by phone, within the restaurant): re-send the welcome to
  the address on file and say "You're already a VIP". No new offer, nothing updated, and nothing
  revealing which detail matched. The demo restaurant is the exception: a returning phone number
  there starts a fresh run.
- **Opted-out address**: write nothing, send one confirmation email with a tokenised `/resubscribe`
  link, and show "Almost there, check your email" without saying why.

A real restaurant's guest gets the offer link by message only; the demo restaurant also shows it on
screen.

## 2. The offer

Every new signup gets exactly one offer: a row with an unguessable token and a link `/go/{token}`.
The welcome automation owns an ordered set of up to five gifts, and the guest's offer carries one
`offer_item` per active gift, each with its own description, promo code and optional link
snapshotted at issue. The guest **picks one**: the first door tapped on any gift is the pick, and
the others are gone. Birthday and one-time campaigns issue a single gift.

- Promo codes are literal (A-Z, 0-9, dash, 2-16 characters). The restaurant's POS honours them; we
  never validate them.
- A gift's link, if set, is where its online door lands; otherwise the restaurant's ordering site.
- Offers never expire. An owner can retire a gift, which stops it going to new guests and keeps its
  figures.
- A text carrying several gifts says how many there are and prints no code.

Recorded per offer: customer, restaurant, issuing campaign, token, issue date, first click, in-store
redemption, and the picked gift. The two dates and the pick are written in one statement.

## 3. The offer link

`restaurant.redemption` is `online` (default), `in-store` or `both`, set by the admin at creation and
read-only to the owner.

**Online-only with one answer** (one gift, or a pick made): `/go/{token}` stamps `clickedAt` if null
and 302s to the gift's link or the restaurant's ordering site. `HEAD` and prefetch requests do not
stamp; a plain GET from a scanner does. A paused restaurant still redirects. An unknown token or no
ordering site is a 404.

**Otherwise** the link opens a hosted, chrome-free offer page: one ticket per gift while choosing
("Choose this gift" reveals a gift's code and doors), the pick alone afterwards. Doors are POSTs:

- **Order online** stamps the click and redirects.
- **Redeem in store** confirms ("only in front of staff"), stamps `redeemedAt` exactly once, and
  turns the ticket into a staff screen with the code and a ten-minute countdown, after which it
  settles to "Redeemed on {date}". The countdown is measured from the server as an age, so a wrong
  phone clock does not distort it. A second tap, or a door on another gift, is refused with a
  message naming the gift.

There is no staff login. The reminder goes to guests who have done neither; the review request
follows the earlier of the two stamps; the dashboard counts each door.

## 4. Messaging

All email goes through Resend, all SMS through a Twilio Messaging Service. A separate cron Worker
calls the app's endpoints on a schedule; previews have no cron.

**Sequence.** The hourly job sends the **reminder** to offers issued four to seven days ago that are
still unused, and the **review request** one to three days after the first engagement. Reminders
follow the welcome and birthday automations; the review request follows the welcome alone; one-time
campaigns get no follow-ups. Each send claims its ledger row before the provider call, so a repeated
pass never mails twice. A failed send is recorded and retried only by an admin. Each stage drains its
window across as many hourly passes as the budget allows; sends that fall past the window are
skipped.

**Look and sender.** Guest emails open with the restaurant's logo (or its initial in a monogram), its
name, and a ticket per gift; the footer reads "Powered by CustomersFly" and carries an unsubscribe
link, `List-Unsubscribe` (not `-Post`), and the restaurant's postal address (ours as fallback).
Sent from the verified subdomain with the restaurant's name, `Reply-To` set to the restaurant's
contact email, which the owner edits.

**Unsubscribe.** `/unsubscribe` (GET shows a confirmation, POST performs it) sets `emailOptedOutAt`
and says to reply STOP for texts. `/resubscribe` is its mirror on the same token. The channels opt
out independently.

**Ledger.** Every guest send on either channel is a `message` row with campaign, stage (`initial`,
`reminder`, `review-request`), recipient, provider id, and error. The Resend webhook folds
delivery, bounce and complaint events onto the row. Operational mail (invites, sign-in codes, lead
alerts, the resubscribe confirmation) is not in the ledger.

### SMS

Every restaurant texts from one shared toll-free number, so every text leads with the restaurant's
name and a guest's STOP covers every restaurant. Whether a campaign texts is `campaign.channels`;
each follow-up stage has its own column.

| Message        | Default | Switch                     |
| -------------- | ------- | -------------------------- |
| Welcome offer  | On      | Welcome automation's page  |
| Offer reminder | Off     | Each automation's page     |
| Review request | On      | Welcome automation's page  |
| Birthday offer | On      | Birthday automation's page |
| Broadcast      | Off     | The composer               |

Switching texts **on** is confirmed with the audience it actually reaches: the welcome text reaches
nobody already on the list; the reminder and review switches reach every guest already inside their
window on the next hourly pass; the birthday reaches guests with a birthday on file. A campaign on
`channels: 'sms'` cannot have texts switched off.

Eligibility: the campaign's channels include SMS, `smsConsentAt` is set, `smsOptedOutAt` is null,
and for the welcome text the signup created the customer. A 21610 from Twilio is cached as
`smsOptedOutAt` and writes no row. There is no status callback and no inbound webhook, so a `sent`
row may be a text a carrier dropped.

Messages are one GSM-7 segment assembled against a septet budget: restaurant-supplied text is folded
to GSM-7, the offer description and greeting are given up first when there is no room, and the code,
the link and the STOP notice never are. The review text links through `/review/{token}`. Spend is
capped per restaurant and globally per day; a send over budget is not an error and is still owed.

### Campaigns

One **Campaigns** page per restaurant, reached by the owner from their dashboard and by an admin
through the same URL.

**Always on** automations list what each sends, whether it is on, whether it texts, offers sent,
used, and the rate. Each opens its own page showing results (with a **By offer** table when the
automation has ever sent more than one gift: Offered, Picked, clicks and redemptions of the picks,
rate), a preview of every message rendered by the real template functions (a stage whose text is
off says so; one that cannot send says why), the ordered set of gifts (add up to five, reorder,
retire, edit in place; the last active gift cannot be retired), and the channel switches. A paused
restaurant's page says so and reads "Paused".

- **Welcome offer**: sent at signup, always on.
- **Birthday offer**: created active on email and text, carrying the welcome offer's text (not its
  code), sent at 9am in the restaurant's timezone, at most once per guest per year. Turning it off is
  confirmed. A restaurant provisioned before this automation existed gains it as a draft on the next
  admin settings save.

**One-time campaigns** (broadcasts in code) are an offer drop (each recipient gets their own link,
one gift) or an announcement (no offer). Plain-text subject and body; optional SMS copy with a live
budget; a preview through the sending code; an email-only test send. Sent now or scheduled in the
restaurant's timezone. Rules:

- Nobody is mailed twice: each recipient is claimed before the send, so an interrupted run resumes.
- The audience is fixed when the run starts.
- A sent broadcast is finished; re-sending is a new broadcast.
- An offer drop reaches the whole list, offer holders included.
- Stopping prevents further sends within a few seconds; nothing is unsent.
- Each guest is reached on the channels they agreed to, counted as guests, not messages.
- Texts are capped by the daily SMS budget; a run over it stays open and finishes the next day.
- Ten broadcasts per restaurant per day.

Sending is paced at roughly a hundred guests a minute by email, about half that on both channels.

## 5. Review request

One to three days after a guest first uses their gift, the hourly job sends the restaurant's Google
review link, welcome-issued offers only, and only when `googleReviewUrl` is set. Review link clicks
are not tracked (Resend click tracking is domain-wide). Net-new reviews are measured from the daily
Places refresh (§6). Demo restaurants send nothing.

## 6. Owner dashboard

`/dashboard` redirects an account with one restaurant and shows a card per restaurant otherwise.
`/dashboard/{slug}` shows:

- Tiles: total signups; link clicks (online and both); in-store redemptions (in-store and both); the
  rate (click-through, redemption, or offer use for `both`); Google reviews now with baseline and
  net new. Each tile is all-time, with the change over the selected range beneath.
- A 7 / 30 / 90 day control scoping the charts: clicks per day, redemptions per day (where the door
  exists), and new Google reviews plotted as the gain over the range. Ninety days is grouped by
  week. Every chart has a "View as table" twin.
- **Signups by source**, a table, when the restaurant has partner codes.

```
Click-through rate     = offers clicked ÷ offers issued
Offer use rate         = offers clicked or redeemed (each once) ÷ offers issued
Net new Google reviews = current reviews − starting reviews
```

There is no revenue figure. Review counts refresh once a day from the Places API; the first reading
is the baseline. A range whose opening level was never read is not charted.

The dashboard also carries Campaigns (§4) and **Settings**, where the owner edits the ordering site
link, the reply-to address, the logo and the guest-page ink, and sees the redemption mode read-only.
The results page offers the signup QR code as a PNG and the printable table card as a download when
one has been made (design and upload stay with CustomersFly). Partner codes are listed read-only on
Campaigns with their downloads.

## 7. Admin console

A CustomersFly administrator can:

- Create a restaurant: name, slug (fixed once created; it is printed), logo (PNG/JPEG/WebP, 2 MB,
  any proportions, never cropped), Google review link, redemption mode, ordering site (required
  when the mode includes online), first welcome offer and promo code, timezone, reply-to, postal
  address. A Google Places search fills in what it can and stores the place id.
- After creation, edit the provisioning facts only (name, timezone, address, place id, review link,
  mode); the owner's fields are edited through Owner view. Switching to a mode with an online door
  is refused while there is no ordering site.
- Invite an owner (creates the account, emails a sign-in link; an existing owner gains the
  restaurant; an admin's address is refused) and remove one (the link only).
- Keep a library of offers a broadcast can attach; compose and stop broadcasts.
- Download the signup QR (SVG or PNG), hold the table-card PDF (the app serves a prompt for an AI
  agent and stores the upload), and manage partner codes (name and a fixed key, each with its own
  QR, card and page).
- View customers and offers (searchable by guest), failed sends with retry (same row, re-checks
  consent and state; a stopped broadcast's rows cannot be retried; one of duplicate siblings is
  retryable), CSV exports (never carrying tokens; the demo excluded), and demo leads.
- Pause a restaurant, which suppresses every automated send; the signup page stays live and links
  keep working.
- See each restaurant's setup gaps (owner, ordering site, address, review link, reply-to), signups,
  clicks and last signup, and the scheduled jobs' heartbeats. CustomersFly is emailed when a job
  goes quiet and when it recovers.

There is no self-serve signup.

## 8. Public demo

`/demo` walks a visitor through four beats across six routes, playing every role: the demo
restaurant's real signup page (plus an "I run a restaurant" lead checkbox), the messages (the
welcome email and text are really sent; the follow-ups are previewed and badged as such), using the
gift (the demo restaurant has both doors; the online door lands on `/demo/ordering`, a stand-in
ordering site), and a dashboard seeded with sample figures plus the visitor's own activity.
Progress comes from the `cf_demo_offer` cookie and what the database records (the offer exists, the
offer was used); the dashboard beat is never marked done.

Guardrails: rate limits per IP and per address (SMS additionally per phone, per restaurant and
globally); the demo restaurant is excluded from reporting and exports; demo customers, offers and
clicks are purged about a week after signup by the hourly job and opportunistically on demo
requests; leads are stored separately and not purged, each alerting CustomersFly by email.

`/pitch` is a chrome-free, `noindex` slide deck pinned to the light palette, deep-linkable by hash,
reachable from the admin rail. `?for=<slug>` selects a prospect profile from
`pitch/prospects.ts` (public facts only; the map ships empty today).

## Roles

| Role          | Signs in with        | Can                                                                                                 |
| ------------- | -------------------- | --------------------------------------------------------------------------------------------------- |
| Guest         | Nothing              | Sign up, receive an offer, use it.                                                                  |
| Owner         | Emailed 6-digit code | See and switch between their restaurants' dashboards, edit campaigns and settings, send broadcasts. |
| Administrator | Emailed 6-digit code | Everything, including any restaurant's owner dashboard.                                             |

Membership is a `restaurant_member` row per pair; every dashboard load and action re-checks it.
Admins pass by role. Nobody can sign themselves up, no account has a password, and administrators
are inserted directly in the database.

## Requirements

- Mobile-first guest pages and messages.
- First click and in-store redemption each recorded exactly once, at the database level.
- One welcome offer per person: unique per restaurant by email and by phone.
- Consent recorded; opt-outs respected by every automated send.
- Strict per-restaurant scoping for owners; CSV export; failed sends retryable by an admin.
- Multiple restaurants from the start, one location each.

## Later

Win-back campaigns, per-restaurant SMS senders, a guest preference centre, Twilio delivery-status
ingestion, an automated monthly owner summary, and multi-location brands.
