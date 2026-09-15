# Provisioning a restaurant

How a real restaurant gets onto CustomersFly. There is no self-serve signup — every account is
created by a CustomersFly admin, which is what makes this a written procedure rather than a
product surface.

Walked end to end against dev on 2026-07-28; the notes below record what actually happened, not
what the code appears to do.

## Before the first restaurant, once per environment

**Admin accounts are created by hand, directly in the database.** Deliberately: an admin can see
and act on every restaurant, it is done a handful of times ever, and a self-serve path would be a
permanent hole for a one-off convenience. Insert the row into `user` with `role = 'admin'` and no
`restaurant_member` row — an admin reaches every restaurant through `/admin` and belongs to none.

Admins sign in with an emailed code, so the address must be a real inbox.

### SMS

**There is nothing per-restaurant to provision.** Every restaurant texts from the same verified
toll-free number, inside one Twilio Messaging Service. The welcome and birthday campaigns are
both created on `'both'` and the welcome offer's review-request texts start on too — so a
restaurant provisioned by the steps below texts its guests the moment it takes its first signup,
asks for the review a day or two after a first guest uses their ordering link, and wishes them a
happy birthday, with no extra step. What that costs in shared sender
identity and a shared STOP list is in [decisions.md §23](decisions.md).

The reminders start on email, and the owner turns them on from their **Campaigns** page (an admin
reaches the same switches by opening the restaurant's own dashboard at
`/dashboard/<slug>/campaigns`):

| Switch                        | Turns on                                                                                                               |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Welcome text                  | already on for every restaurant                                                                                        |
| Review request texts          | already on — the ask sent one to three days after a guest first uses their ordering link (welcome offers only)         |
| Reminder texts                | the reminder four days after signup, if the link is still unclicked; one switch each on the welcome and birthday pages |
| Birthday text                 | already on — the birthday offer, at 9am local                                                                          |
| the composer's channel picker | one broadcast at a time                                                                                                |

Worth saying to a new client at handover: texts reach only the guests who ticked the box, they cost
money per message, and a guest who replies STOP stops hearing from every restaurant on the shared
number — not only theirs.

Once per environment, on the **app** Worker (not the cron one):

```
wrangler secret put TWILIO_ACCOUNT_SID
wrangler secret put TWILIO_API_KEY_SID
wrangler secret put TWILIO_API_KEY_SECRET
wrangler secret put TWILIO_MESSAGING_SERVICE_SID
```

Leave all four unset on previews. `isSmsConfigured()` then returns false, the send is skipped
before any spend budget is charged, and the welcome email goes out as normal — which is the
behaviour previews want, not a misconfiguration to fix.

Two things to set up in the Twilio console, both of which the code cannot do for itself:

- A **usage trigger** on daily spend (Monitor → Alerts). The app's own caps —
  `src/lib/server/sms/limits.ts`, per restaurant and global per day — are the real ceiling, but
  they live in a deploy. The Twilio-side alert is what tells a human when the ceiling was
  approached at all.
- Nothing pointed at a **status callback URL**. There is no webhook route, deliberately, and
  setting one sprays error 11200 through the debugger — see [decisions.md §1](decisions.md).

Because there are no webhooks, Twilio accepting a message is all the ledger ever learns. Check
the console's message logs periodically for delivery errors that never reach us (30007 carrier
filtering, 30032 an unverified sender): a `message` row can read `sent` for a text a carrier
dropped. A cluster of **21610** is a wave of STOP replies — worth tracing to whichever
restaurant's send triggered it, since the block applies to every restaurant on the shared number.

## The steps

### 1. Create the restaurant

`/admin` → **New restaurant**.

The form is **three steps and one save** — the restaurant, its welcome offer, then brand and
contact. Nothing is written until _Create restaurant_ on the last step, and the panel down the
right draws the guest's side of what you are typing: the signup page they land on and the welcome
offer they get. Use it. It is the only place the offer wording, the promo code and the ordering
host are seen together before a guest sees them.

Search the restaurant on Google first. Picking a result fills in the **name, postal address,
timezone and Google review link**, derives the slug, and prefills the ordering site from the
listing's website when the field is still empty. Everything stays editable.

Then fill in by hand — the picker cannot know these:

| Field               | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| First welcome offer | Required. Shown to guests verbatim: "A free mezze plate on your next visit". The welcome can give a guest a choice of up to **five** offers, and the guest picks one — this is the first. After creation every offer is the owner's, on Campaigns → Always on, and an admin edits them there through Owner view.                                                                                                                                                                                                                                                                                                 |
| Guests redeem       | **Online only** (the default), **In the restaurant only**, or **Online or in the restaurant**. Decides what the offer link does: a straight redirect to the ordering site, or a hosted page with a "Redeem in store" door that shows staff a ten-minute countdown. Set here and here only — owners see it on Settings but cannot change it, because it changes what every link already in guests' inboxes does. Ask the restaurant how their guests actually order before choosing.                                                                                                                              |
| Ordering site link  | **Required whenever the mode above includes online** — where the online door sends guests unless an offer carries its own link (owners set those per offer, from Campaigns). Put the **generic ordering page** here, never the welcome item's page: this URL is the fallback for every offer the restaurant ever sends. An in-store-only restaurant may leave it empty. The picker may prefill it from the Google listing, but check it is the restaurant's actual online-ordering page, not just their homepage. After creation it is the owner's, on Settings, and an admin edits it there through Owner view. |
| Welcome promo code  | Optional. A literal code the restaurant's own POS honors at checkout — letters, digits and dashes, 2–16 characters. Messages show it beside its own offer, and each offer in the set carries its own code. A **text** that carries several offers says how many there are to pick from and prints no code: a list of offers does not fit one segment, and the page behind the link carries each code beside its own offer.                                                                                                                                                                                       |
| Reply-to address    | Where guest replies go — `Reply-To` on every email we send for them. Our sending address doesn't receive mail, so without it a guest who replies reaches nobody. After creation it is the owner's, on Settings, where the page shows the From and Reply-To pair and warns when it is empty; an admin edits it there through Owner view.                                                                                                                                                                                                                                                                          |
| Logo                | Optional. PNG, JPEG or WebP, up to 2 MB, any proportions (shown at a fixed height, never cropped). Shown on the signup page and at the top of every email to guests; without one both show the restaurant's initial in a badge. After creation it is the owner's, on Settings, and an admin changes it there through Owner view.                                                                                                                                                                                                                                                                                                                                           |

One thing is fixed at creation and worth pausing on:

- **The slug can't be changed afterwards.** The printed QR codes point at `/{slug}/vip`.

Creating the restaurant automatically creates its welcome campaign and offer template. Nothing
else needs setting up for the core loop to run.

It also creates a **birthday campaign, already sending**, on email and text. It opens on **the
same offer text you typed for the welcome offer** — so that box is worth writing as an offer the
restaurant is happy to honour on any day, not only at signup. The owner rewords it on their
Campaigns page; the promo code is not copied across. There is no admin step here — leave it alone;
the switch and the wording are theirs.

A restaurant provisioned before this automation existed gains its campaign the next time anyone
saves its settings, and that one arrives **switched off** — its owner has never been shown the
feature, and a save about something else must not start texting their guests. Turning it on is
their click, on their own Campaigns page.

### 2. Invite the owner

The restaurant's own page → **Owner access** → **Invite owner**. That is the only place to invite from;
the restaurant list carries no button for it, deliberately — inviting and removing an owner are the
same work on the same list of people, so they sit together on the page the owner belongs to.

**An email that already owns a restaurant can be given another one.** Inviting an existing owner
adds the new restaurant to their account rather than refusing — they sign in once and switch
between their restaurants from the dashboard.

|                                         |                                                      |
| --------------------------------------- | ---------------------------------------------------- |
| Different emails, different restaurants | Fine. The normal case.                               |
| Different emails, **same** restaurant   | Fine — a restaurant can have several owners.         |
| **Same** email, several restaurants     | Fine. That is what the invite now does.              |
| An **admin's** address                  | Refused — an admin already reaches every restaurant. |

So an admin's own address still cannot double as an owner's, which is the first thing you hit
onboarding a test restaurant under your own email. Use a separate address for that.

Inviting the same owner to the same restaurant twice is harmless — it is the admin confirming
something already true, and nothing changes.

The owner gets an email with a sign-in link. There is no password: they get a code by email each
time they sign in.

**Taking a restaurant away from an owner** — a sold restaurant, a partner who left, a test owner
you are done with — is the same card → **Remove** beside their email.
It removes that one link and nothing else: the account stays, any other restaurant it holds
stays, and an owner left with none simply has nothing to look at until they are invited
somewhere. Nothing is sent to them. A dashboard they have open loses the restaurant on its next
click, since every page re-checks the membership. Deleting an account outright is still a by-hand
operation.

### 3. Print the QR code

The restaurant's page links to its QR page at `/admin/restaurants/{id}/qr`, which shows the code
and serves the downloads from `/admin/restaurants/{id}/qr/download` — SVG by default, PNG with
`?format=png`. It points at `/{slug}/vip`. Send the printer the SVG; the PNG is the one that goes
into a design tool or a post.

The same page turns the code into the **printed table card**: it carries a ready-made prompt for
whatever AI agent you use — copy it, hand it over together with the downloaded SVG, and it comes
back as a half-Letter (5.5 × 8.5 in) PDF in the restaurant's colours. Upload the finished PDF on
the same page; it is kept there per restaurant, so a reprint is a download
(`/admin/restaurants/{id}/qr/pdf`), not a redesign. The app never generates the PDF itself — no
PDF library runs on workerd.

The owner has the same code on their own dashboard, as a print-ready PNG. They never need to ask us
for a reprint — the slug cannot change, so an old code and a new one are the same code.

**Partner codes.** When a local business agrees to put a card in its window, add it under
**Partner codes** on the same page: the business's name, and a code name that becomes the key on the
URL (`/{slug}/vip?via=main-street-barber`). The key is printed, so it cannot be changed afterwards —
create a new code rather than renaming one. Each code has its own page with the same four-step card
recipe (the prompt says the card hangs in that partner's window) and its own SVG, PNG and PDF
downloads. Retire a code when the partnership ends; guests who still scan it are still credited to
it. The owner sees the live codes on their Campaigns page, with the PNG and the card.

### 4. Hand over

The restaurant needs two things:

1. The **owner's email address** — they sign in at `/login` and get a code by email.
2. The **printed QR code** for the table — the half-Letter PDF from the QR page when one has been
   made, the bare code otherwise — and a note that their dashboard has both files, the card PDF
   and the bare code, so reprints do not come through us.

Worth saying at the same time: the **welcome offers**, the **logo**, the **ordering site link**
and the **reply-to address** are theirs to change — and after creation, only there: our own
restaurant page edits the provisioning facts alone (decisions.md §54), so we change those four
through Owner view too. Their dashboard's Settings page edits all three — the logo shows on
the signup page and at the top of every email their guests get, the ordering link is where every
offer link sends guests, and the reply-to is where a guest who writes back lands — so if what we
entered at creation goes stale, they do not need to come back to us for it. The reply-to is the one
most likely to: a restaurant that changes its info@ address will otherwise go on losing replies
silently, and nothing bounces to tell them.

## What the guest sees, and what it triggers

A guest scans the QR, lands on `/{slug}/vip`, and gives their name, email and **phone** — phone is
required, birthday is optional. They must tick the consent box.

On submit: a customer row, an offer with its own tracked ordering link, and a welcome message on
both channels — the link, plus the promo code when the offer carries one. One offer, but it offers
**every active welcome offer** to choose from and the guest picks one: the page behind the link
draws a ticket per gift until the first button is tapped. The offer never expires; there is no
window to explain at handover. An owner can **retire** an offer, which stops it going out to new
guests and leaves it on the page of any guest still choosing.

What the link does follows the mode the restaurant was created with. For an **online-only**
restaurant, `/go/{token}` records the click and sends the guest on to the restaurant's own ordering
site, code in hand; the restaurant's POS is what honors the code. The click is recorded once —
later taps still redirect but move nothing. For a restaurant with an **in-store** door, the link
opens a hosted offer page with a button per door: "Order online" does exactly the above, and
"Redeem in store" asks the guest to confirm in front of staff, marks the gift redeemed once, and
shows staff the gift, the code and a countdown from ten minutes. Tell the restaurant's staff what
that screen looks like before the first guest shows it to them: a live countdown means it just
happened, a settled "Redeemed on" badge means it is spent.

The hourly job runs the rest of the sequence off either signal: a **reminder** 4 days after issue
to a guest who has done neither, and the **review request** one to three days after the first one
— the click or the redemption, whichever came first (welcome offers only, and only when the
restaurant has a Google review link).

One guest per number as well as per address: a signup with a known phone and a new email is the
existing guest, re-sent their gift at the address on file. And the signup screen never shows a real
restaurant's guest their offer link — it arrives by message only, which is what stops anyone
minting a gift from the public form and redeeming it on the spot.

## Verifying an onboarding worked

**Start at `/admin`.** The restaurant's row carries a **Setup** column that names anything still
missing — no owner, no ordering site, no postal address, no review link, no contact email — and
reads _Ready_ when there is nothing left. The configuration gaps are worth finishing even
though the restaurant takes signups without them: each degrades something quietly, with no error
anywhere — a missing ordering site most of all, since every offer link answers 404 until it is set
(see the table under step 1). The **Activity** column beside it shows signups, link clicks and how
long ago the last guest joined, so a restaurant whose QR code never made it onto the tables is
visible without opening it.

Opening the restaurant expands the same verdict into what each gap actually costs.

The owner's dashboard is the confirmation the _restaurant_ sees — the signup, and after the guest
uses their link, the click and the click-through rate. The Google review count is baselined
at provisioning, so net-new reviews only start appearing the following day.

`/admin` also carries the **Scheduled jobs** card. If either job reads _Overdue_, the sequence isn't
running: no reminder and no review request will go out for anyone. Welcome messages keep going out
regardless — the signup sends them, not the cron — see
[decisions.md, "A job proves it is alive by writing a row"](decisions.md).

## Before deploying migration 0031 (in-store redemption)

`0031_in_store_redemption.sql` adds a **unique** index on `(restaurant_id, phone)` over `customer`.
The deploy rolls back — safely, nothing ships — if production already holds two guests on one
number at one restaurant. Run this first:

```sql
select restaurant_id, phone, count(*) from customer group by 1, 2 having count(*) > 1;
```

Resolve any rows it returns by hand (they are the same person twice; keep the older row, whose
offer is the one in their inbox) and re-run until it returns nothing. Rows written before 0031
keep the phone as the guest typed it; only rows from 0031 on are stored normalized, so the query
can only see duplicates that are byte-identical. That is the bound, and it is accepted
(decisions.md §50).

## Before deploying migrations 0033 and 0034 (welcome offer choice)

`0033_welcome_offer_items.sql` moves each offer's text into an `offer_item` and hands each
automation's template to the automation. It raises — safely, nothing ships — if one template is the
`template_id` of **two** automation campaigns, because the backfill would then give it to whichever
campaign the update reached last. `ensureCampaign` has never produced that state, so this should
return nothing:

```sql
select template_id, count(*) from campaign
where type in ('welcome', 'birthday') and template_id is not null
group by 1 having count(*) > 1;
```

Resolve a row it returns by giving one of the two campaigns its own template (copy the text into a
new `offer_template` row and point that campaign at it), then re-run. The migration's second guard
counts offers against gifts and raises unless every offer got exactly one; the only way to miss one
is an offer whose campaign has no `template_id` at all, which nothing writes.

`0034_offer_choice.sql` then adds `offer.chosen_item_id` and backfills it on every engaged offer from
its single item. Its guard raises unless every engaged offer came out picked, which 0033's own guard
already guarantees. Nothing to run by hand for it.

## Deploying a migration that builds an index

Only needed once `offer` (or any table a migration indexes) is big enough that building the index
would be felt. Below that, do nothing — the migration handles itself. The indexes this applies to
so far: the two partial indexes 0022 built on `offer`, and 0031's `offer_engaged_idx` and
`customer_restaurant_phone_uq`.

The constraint: `drizzle-kit migrate` runs every pending migration in a single transaction, and
Postgres refuses `CREATE INDEX CONCURRENTLY` inside one. So the concurrent build happens by hand,
_before_ the deploy, and the migration's `IF NOT EXISTS` then finds the index already there and does
nothing.

1. **Check the migration says `IF NOT EXISTS`.** It is what makes step 5 a no-op, and `db:generate`
   does not emit it — someone has to add it by hand. A guard in `src/tests/meta.spec.ts` fails the
   suite if a new migration creates an index without it, so this should already be true; if it is
   not, the migration has not merged yet and can still be edited. Once it _has_ been applied
   anywhere, editing it is a lie the migrator cannot notice (decisions.md §26) — at that point stop
   and take the plain lock, or ship a follow-up migration.

2. Against the production branch, build each index the migration declares — copy the definition
   from the migration file verbatim, adding only `CONCURRENTLY`:

   ```sql
   CREATE INDEX CONCURRENTLY IF NOT EXISTS "offer_unclicked_issued_idx"
     ON "offer" USING btree ("issued_at") WHERE clicked_at is null;
   ```

3. **Check it is valid.** `CREATE INDEX CONCURRENTLY` can fail part-way and leave an unusable index
   behind, which `IF NOT EXISTS` will then happily skip — the migration passes and the queries stay
   slow, silently.

   ```sql
   select indexrelid::regclass, indisvalid from pg_index where not indisvalid;
   ```

   Anything listed must be dropped and rebuilt before deploying.

4. **Check it is the right index.** `IF NOT EXISTS` matches on name alone, so an index with the same
   name and a different definition also satisfies the migration.

   ```sql
   select indexdef from pg_indexes
   where indexname in ('offer_unclicked_issued_idx', 'offer_clicked_idx', 'offer_customer_active_uq');
   ```

   Diff that against the migration text. The suite's plan tests (`schema.spec.ts`) cannot catch this
   — they run against PGlite and never see production's indexes.

5. Merge. The migration is now a no-op, and the deploy proceeds without taking a lock.

If you skip all this and the table turns out to be large, the failure is safe rather than silent:
the migration sets `lock_timeout`, so it gives up instead of queueing writes behind itself, the
transaction rolls back and the deploy fails with nothing applied.

## Things that surprised us on the first run

- The guest signup form gives no visible error when phone is missing — native validation blocks
  the submit silently. If a submit appears to do nothing, that's the usual cause.
