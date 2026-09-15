# Provisioning a restaurant

There is no self-serve signup; a CustomersFly admin creates every restaurant. The admin handbook at
`/admin/handbook` covers the same steps from inside the console.

## Once per environment

- **Admin accounts** are inserted by hand: a `user` row with `role = 'admin'` and no
  `restaurant_member` row. The address must be a real inbox, since sign-in is an emailed code.
- **Twilio secrets** on the app Worker (not the cron one): `TWILIO_ACCOUNT_SID`,
  `TWILIO_API_KEY_SID`, `TWILIO_API_KEY_SECRET`, `TWILIO_MESSAGING_SERVICE_SID`. Leave them unset on
  previews; texts are then skipped before any budget is charged.
- In the Twilio console: a daily-spend usage trigger (the app's caps in `sms/limits.ts` are the
  real ceiling, but nothing tells a human when they are approached), and **no status callback
  URL** (see `decisions.md`, "No Twilio webhooks"). Check the console's message logs now and then for
  delivery errors that never reach us; a cluster of 21610s is a wave of STOP replies.

Nothing SMS-related is per restaurant. Every restaurant texts from the shared number, and the
welcome, review-request and birthday texts are on from creation. Reminder texts start off and the
owner turns them on from Campaigns. Tell a new client that texts cost money per message and that a
guest's STOP covers every restaurant on the number.

## Steps

### 1. Create the restaurant

`/admin` → **New restaurant**. Three steps, one save. Search the restaurant on Google first: it
fills the name, address, timezone and review link, derives the slug, and prefills the ordering site
from the listing when empty. Then by hand:

| Field               | Notes                                                                                                                                                                                    |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| First welcome offer | Required, shown verbatim. The welcome can offer up to five gifts; this is the first. After creation the set is the owner's, on Campaigns.                                                |
| Guests redeem       | Online only (default), in the restaurant only, or both. Fixed here: it changes what every link in every inbox does. Ask how their guests actually order.                                 |
| Ordering site link  | Required when the mode includes online. The **generic** ordering page, never an item page: it is the fallback for every offer. Check the prefill is the ordering page, not the homepage. |
| Welcome promo code  | Optional. A code the POS honours; 2-16 letters, digits and dashes.                                                                                                                       |
| Reply-to address    | Where guest replies land. Without it a reply reaches nobody. The owner's to edit afterwards.                                                                                             |
| Logo                | Optional. PNG, JPEG or WebP up to 2 MB, any proportions. The owner's to edit afterwards.                                                                                                 |

The slug cannot change afterwards; it is printed on the QR codes.

Creation also makes the welcome campaign and a **birthday campaign, already sending** on email and
text, carrying the welcome offer's text (not the code). Write the offer as one the restaurant would
honour on any day. A restaurant provisioned before that automation existed gains it as a draft on
the next settings save.

### 2. Invite the owner

The restaurant's page → **Owner access** → **Invite owner**. An existing owner gains the restaurant;
an admin's own address is refused, so use a separate address for test restaurants. The owner gets a
sign-in link; there is no password. **Remove** takes the link away and nothing else.

### 3. Print the QR code

`/admin/restaurants/{id}/qr` shows the code and its downloads (`qr/download`, SVG by default,
`?format=png`). Send the printer the SVG. The same page carries the prompt for the table card: hand
it and the SVG to an AI agent, upload the half-Letter PDF it returns, and reprints are a download
from then on. The owner has the PNG and the card on their own dashboard.

**Partner codes**: add one under Partner codes with the business's name and a key that becomes
`?via={key}`. The key is printed, so it cannot change; create a new code instead. Each has its own
page with the card recipe and downloads. Retire it when the partnership ends; scans still credit it.

### 4. Hand over

The owner needs their sign-in address and the printed card. Say that the welcome offers, logo,
ordering site and reply-to are theirs to change on their dashboard, and only there; we change them
through Owner view too.

## What the guest sees

Scan, `/{slug}/vip`, name, email, phone (required), birthday (optional), consent. On submit: a
customer row, an offer with every active welcome gift to choose from, and the welcome on both
channels. What the link does follows the mode (see `functional-spec.md` §3). The hourly job then
sends the reminder four days after issue if the gift is unused, and the review request one to three
days after first use (welcome offers only, and only with a Google review link).

## Verifying it worked

`/admin` shows each restaurant's setup gaps (owner, ordering site, address, review link, reply-to)
and its signups, clicks and last signup. Gaps do not block signups but each degrades something
silently; a missing ordering site means every online link 404s. The **Scheduled jobs** card says
whether the sequence is running; welcome messages go out from the signup regardless.

The Google review count is baselined at provisioning, so net-new appears from the next day.

## Deploying a migration that builds a large index

Only needed once a table is big enough that the build would be felt. Migrations run in one
transaction and cannot use `CONCURRENTLY`, so:

1. Check the migration says `CREATE INDEX IF NOT EXISTS` (a `meta.spec.ts` guard requires it).
2. Build the index by hand against production, copying the definition verbatim plus `CONCURRENTLY`.
3. Check it is valid: `select indexrelid::regclass from pg_index where not indisvalid;` must be empty.
4. Check the definition matches the migration (`IF NOT EXISTS` matches on name alone).
5. Merge. The migration is a no-op.

If skipped, the migration's `lock_timeout` makes the deploy fail cleanly rather than queue writes.

## Known quirks

- The signup form gives no visible error when the phone is missing; native validation blocks the
  submit silently.
