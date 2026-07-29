# Provisioning a restaurant

How a real restaurant gets onto CustomersFly. There is no self-serve signup — every account is
created by a CustomersFly admin, which is what makes this a written procedure rather than a
product surface.

Walked end to end against dev on 2026-07-28; the notes below record what actually happened, not
what the code appears to do.

## Before the first restaurant, once per environment

**Admin accounts are created by hand, directly in the database.** Deliberately: an admin can see
and act on every restaurant, it is done a handful of times ever, and a self-serve path would be a
permanent hole for a one-off convenience. Insert the row into `user` with `role = 'admin'` and
`restaurant_id = null`.

Admins sign in with an emailed code, so the address must be a real inbox.

## The steps

### 1. Create the restaurant

`/admin` → **New restaurant**.

Search the restaurant on Google first. Picking a result fills in the **name, postal address,
timezone and Google review link**, and derives the slug and offer code prefix. Everything stays
editable.

Then fill in by hand — the picker cannot know these:

| Field | Notes |
|---|---|
| Welcome offer | Required. Shown to guests verbatim: "A free mezze plate on your next visit". |
| Average check | Used to estimate revenue on the owner's dashboard. |
| Contact email | Where guest replies go. Our sending address doesn't receive mail, so without it a guest who replies reaches nobody. |

Two things are fixed at creation and worth pausing on:

- **The slug can't be changed afterwards.** The printed QR codes point at `/{slug}/vip`.
- **The code prefix** appears on every offer code (`OLE-N5DHH4`), so it is on paper and in inboxes.

Creating the restaurant automatically creates its welcome campaign and offer template. Nothing
else needs setting up for the core loop to run.

### 2. Invite the owner

From the restaurant list → **Invite owner**.

**The owner's email must not already have a CustomersFly account.** The form refuses it with
*"That email already has a CustomersFly account."* The rule behind that message is narrower than
it sounds — `user.email` is globally unique, and an account carries exactly one `restaurant_id`:

| | |
|---|---|
| Different emails, different restaurants | Fine. The normal case. |
| Different emails, **same** restaurant | Fine — a restaurant can have several owners, and the invite button stays available after the first. |
| **Same** email, two restaurants | Refused. There is no way to attach one account to two restaurants. |

Two consequences worth knowing before you promise anything:

- An admin's own address cannot double as an owner's. Onboarding a test restaurant under your own
  email is the first thing that hits this.
- **An owner with two locations needs two email addresses.** The refusal is clean — nothing is
  created and the existing account stays attached to its original restaurant — but there is no
  override, and no notion of one account seeing two restaurants. They sign in separately to each,
  and because a sign-in replaces the current session, switching between their own restaurants
  means signing out and back in.

  In practice a plus-address (`ana+second@theirplace.com`) is the least painful route where their
  mail provider supports it — Google Workspace and Microsoft 365 both do. Both sign-in codes then
  arrive in one inbox even though the accounts stay separate. Multi-location under a single login
  is Phase 3.

The owner gets an email with a sign-in link. There is no password: they get a code by email each
time they sign in.

### 3. Create the staff login

From the restaurant list → **Create staff**.

The password is **shown exactly once**, at creation. Write it down before leaving the page. If
it's lost, rotate it — the owner can do this themselves from their dashboard.

The sign-in name is `{slug}@staff.customersfly.com`. It is a name to type, not an inbox; nothing
is ever delivered there. One shared login per restaurant, meant to stay signed in on the device at
the counter.

### 4. Print the QR code

The restaurant's page has the signup QR, served as SVG from
`/admin/restaurants/{id}/qr`. It points at `/{slug}/vip`.

### 5. Hand over

The restaurant needs three things:

1. The **owner's email address** — they sign in at `/login` under *Restaurant owner* and get a code.
2. The **staff sign-in name and password** — `/login` under *Staff*.
3. The **printed QR code** for the table.

## What the guest sees, and what it triggers

A guest scans the QR, lands on `/{slug}/vip`, and gives first name, email and **phone** — phone is
required, birthday is optional. They must tick the consent box.

On submit: a customer row, an offer with a unique code, and a welcome email. **Offer expiry counts
from the restaurant's local date**, not UTC — an offer issued at 20:27 on Jul 28 in New York with a
30-day window expires at the end of Aug 27 local, not Aug 28.

Redemption happens at `/redeem`, which is the only redemption page. It is login-free **only** for
the demo restaurant; a real restaurant's code requires that restaurant's staff login or a
CustomersFly admin. Staff type the code, see the guest's name and the offer, and confirm. An offer
redeems exactly once — a second lookup reports *"Already redeemed"* with the date. Staff can
optionally record the table's check amount, which is what turns the owner's revenue figure from
estimated into recorded.

From there the scheduled sequence takes over: a **reminder** 4 days after an unredeemed offer was
issued, and a **review request** the day after a redemption.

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

`/admin` also carries the **Scheduled jobs** card. If either job reads *Overdue*, the sequence
isn't running and no reminder or review request will go out for anyone — see
[decisions.md, "A job proves it is alive by writing a row"](decisions.md).

## Things that surprised us on the first run

- The guest signup form gives no visible error when phone is missing — native validation blocks
  the submit silently. If a submit appears to do nothing, that's the usual cause.
- Owner sign-in and staff sign-in are different mechanisms on the same page, under separate tabs:
  owners get an emailed code, staff use the shared password.
