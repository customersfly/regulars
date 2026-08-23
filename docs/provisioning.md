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
toll-free number, inside one Twilio Messaging Service. The welcome campaign is created on
`'both'` and its review-request texts start on too — so a restaurant provisioned by the steps
below texts its guests the moment it takes its first signup, and asks for the review the moment a
first offer is redeemed, with no extra step. What that costs in shared sender identity and a
shared STOP list is in [decisions.md §23](decisions.md).

Everything else starts on email, and the owner turns it on from their **Campaigns** page (an admin
reaches the same switches at `/admin/restaurants/<id>/campaigns`):

| Switch | Turns on |
| --- | --- |
| Welcome text | already on for every restaurant |
| Review request texts | already on — the request sent at redemption (welcome offers only) |
| Reminder texts | the reminder four days after signup; one switch each on the welcome and birthday pages |
| Birthday text | the birthday offer, at 9am local |
| the composer's channel picker | one broadcast at a time |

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

Search the restaurant on Google first. Picking a result fills in the **name, postal address,
timezone and Google review link**, and derives the slug and offer code prefix. Everything stays
editable.

Then fill in by hand — the picker cannot know these:

| Field | Notes |
|---|---|
| Welcome offer | Required. Shown to guests verbatim: "A free mezze plate on your next visit". The owner can change it later themselves, from Campaigns → Always on. |
| Average check | Used to estimate revenue on the owner's dashboard. Optional but worth asking for: left blank, the dashboard estimates from the restaurant's own recorded checks once it has three of them, and reports recorded takings alone until then. The owner's own figure is the better one — it covers every cover, not just the ones staff typed in. |
| Contact email | Where guest replies go. Our sending address doesn't receive mail, so without it a guest who replies reaches nobody. |
| Logo | Optional. PNG, JPEG or WebP, up to 2 MB. Shown on the signup page and at the top of every email to guests; without one both show the restaurant's initial in a badge. The owner can upload or change it later themselves, from Settings. |

Two things are fixed at creation and worth pausing on:

- **The slug can't be changed afterwards.** The printed QR codes point at `/{slug}/vip`.
- **The code prefix** appears on every offer code (`OLE-N5DHH4`), so it is on paper and in inboxes.

Creating the restaurant automatically creates its welcome campaign and offer template. Nothing
else needs setting up for the core loop to run.

It also creates a **birthday campaign as a draft**, with a suggested offer, so the owner finds it
waiting on their Campaigns page rather than having to ask for it. Nothing is sent until they turn
it on, and there is no admin step here — leave it alone. A restaurant provisioned before this
existed gains its draft the next time anyone saves the restaurant's settings.

### 2. Invite the owner

From the restaurant list → **Invite owner**.

**An email that already owns a restaurant can be given another one.** Inviting an existing owner
adds the new restaurant to their account rather than refusing — they sign in once and switch
between their restaurants from the dashboard.

| | |
|---|---|
| Different emails, different restaurants | Fine. The normal case. |
| Different emails, **same** restaurant | Fine — a restaurant can have several owners. |
| **Same** email, several restaurants | Fine. That is what the invite now does. |
| An **admin's** address | Refused — an admin already reaches every restaurant. |
| A **staff** login | Refused — a staff login's name is one restaurant's slug. |

So an admin's own address still cannot double as an owner's, which is the first thing you hit
onboarding a test restaurant under your own email. Use a separate address for that.

Inviting the same owner to the same restaurant twice is harmless — it is the admin confirming
something already true, and nothing changes.

The owner gets an email with a sign-in link. There is no password: they get a code by email each
time they sign in.

**Taking a restaurant away from an owner** — a sold restaurant, a partner who left, a test owner
you are done with — is the restaurant's own page → **Access** → **Remove** beside their email.
It removes that one link and nothing else: the account stays, any other restaurant it holds
stays, and an owner left with none simply has nothing to look at until they are invited
somewhere. Nothing is sent to them. A dashboard they have open loses the restaurant on its next
click, since every page re-checks the membership. The staff login has no Remove — its name *is*
the restaurant — and deleting an account outright is still a by-hand operation.

### 3. Create the staff login

From the restaurant list → **Create staff**.

The password is **shown exactly once**, at creation. Write it down before leaving the page. If
it's lost, rotate it — the owner can do this themselves from their dashboard.

The sign-in name is `{slug}@staff.customersfly.com`. It is a name to type, not an inbox; nothing
is ever delivered there. One shared login per restaurant, meant to stay signed in on the device at
the counter.

### 4. Print the QR code

The restaurant's page has the signup QR, served from `/admin/restaurants/{id}/qr` — SVG by default,
PNG with `?format=png`. It points at `/{slug}/vip`. Send the printer the SVG; the PNG is the one
that goes into a design tool or a post.

The owner has the same code on their own dashboard, as a print-ready PNG. They never need to ask us
for a reprint — the slug cannot change, so an old code and a new one are the same code.

### 5. Hand over

The restaurant needs three things:

1. The **owner's email address** — they sign in at `/login` under *Restaurant owner* and get a code.
2. The **staff sign-in name and password** — `/login` under *Staff*.
3. The **printed QR code** for the table — and a note that their dashboard has the file, so more
   copies do not come through us.

Worth saying at the same time: the **logo** is theirs to change. Their dashboard's Settings page
uploads, replaces or removes it, and it shows on the signup page and at the top of every email
their guests get — so if the one we uploaded at creation is stale, they do not need to come back
to us for it.

## What the guest sees, and what it triggers

A guest scans the QR, lands on `/{slug}/vip`, and gives their name, email and **phone** — phone is
required, birthday is optional. They must tick the consent box.

On submit: a customer row, an offer with a unique code, and a welcome email. **Offer expiry counts
from the restaurant's local date**, not UTC — an offer issued at 20:27 on Jul 28 in New York with a
30-day window expires at the end of Aug 27 local, not Aug 28.

Redemption has two paths. The staff one is `/redeem`: login-free **only** for the demo restaurant;
a real restaurant's code requires that restaurant's staff login or a CustomersFly admin. Staff
type the code, see the guest's name and the offer, and confirm. The guest one is on the offer page
itself: the guest can mark their own offer redeemed, in front of staff — no login, the offer token
is the credential (functional spec §3). Either way an offer redeems exactly once — a second lookup
reports *"Already redeemed"* with the date. Staff can optionally record the table's check amount
(on `/redeem`, whichever path redeemed the offer), which is what turns the owner's revenue figure
from estimated into recorded.

Confirming the code also sends the **review request**, in that same request — so the ask lands while
the guest is still at the table. The hourly job takes over the rest of the sequence: a **reminder**
4 days after an unredeemed offer was issued, and a two-day backstop for any review request the
redemption itself could not send.

## Verifying an onboarding worked

**Start at `/admin`.** The restaurant's row carries a **Setup** column that names anything still
missing — no owner, no staff login, no postal address, no review link, no contact email — and
reads *Ready* when there is nothing left. The three configuration gaps are worth finishing even
though the restaurant works without them: each disables something quietly, with no error anywhere
(see the table under step 1). The **Activity** column beside it shows signups, redemptions and how
long ago the last guest joined, so a restaurant whose QR code never made it onto the tables is
visible without opening it.

Opening the restaurant expands the same verdict into what each gap actually costs.

The owner's dashboard is the confirmation the *restaurant* sees — the signup, the welcome offer,
and after a redemption the repeat visit and redemption rate. The Google review count is baselined
at provisioning, so net-new reviews only start appearing the following day.

`/admin` also carries the **Scheduled jobs** card. If either job reads *Overdue*, the sequence isn't
running: no reminder will go out for anyone, and any review request the redemption itself could not
send stays unsent. Review requests from redemptions keep going out regardless — they do not depend
on the cron — see
[decisions.md, "A job proves it is alive by writing a row"](decisions.md).

## Deploying a migration that builds an index

Only needed once `offer` (or any table a migration indexes) is big enough that building the index
would be felt. Below that, do nothing — the migration handles itself.

The constraint: `drizzle-kit migrate` runs every pending migration in a single transaction, and
Postgres refuses `CREATE INDEX CONCURRENTLY` inside one. So the concurrent build happens by hand,
*before* the deploy, and the migration's `IF NOT EXISTS` then finds the index already there and does
nothing.

1. **Check the migration says `IF NOT EXISTS`.** It is what makes step 5 a no-op, and `db:generate`
   does not emit it — someone has to add it by hand. A guard in `src/tests/meta.spec.ts` fails the
   suite if a new migration creates an index without it, so this should already be true; if it is
   not, the migration has not merged yet and can still be edited. Once it *has* been applied
   anywhere, editing it is a lie the migrator cannot notice (decisions.md §26) — at that point stop
   and take the plain lock, or ship a follow-up migration.

2. Against the production branch, build each index the migration declares — copy the definition
   from the migration file verbatim, adding only `CONCURRENTLY`:

   ```sql
   CREATE INDEX CONCURRENTLY IF NOT EXISTS "offer_unredeemed_issued_idx"
     ON "offer" USING btree ("issued_at") WHERE redeemed_at is null;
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
   select indexdef from pg_indexes where indexname in ('offer_unredeemed_issued_idx', 'offer_redeemed_idx');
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
- Owner sign-in and staff sign-in are different mechanisms on the same page, under separate tabs:
  owners get an emailed code, staff use the shared password.
