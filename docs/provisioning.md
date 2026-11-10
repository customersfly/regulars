# Provisioning

## Environment setup

- Configure the app's settings from [.env.example](../.env.example) and the R2 bindings in
  `wrangler.jsonc`. Production's `DATABASE_URL` is also a GitHub Actions secret for migrations.
- Insert the initial admin as a `user` row with `role = 'admin'`. Use a reachable inbox; sign-in
  requires an emailed code. Admins need no `restaurant_member` row.
- Configure Resend's sender and its JSON webhook at `/api/resend`; set the webhook's signing
  secret as `RESEND_WEBHOOK_SECRET` on the app Worker.
- Configure the shared Twilio Messaging Service on the app Worker. Set no inbound or status
  callback URL: neither endpoint is implemented. Keep these credentials unset on previews.
- Preview secrets live in the Previews Base configuration, set once with
  `npx wrangler preview base-config secret put <NAME>`: `BETTER_AUTH_SECRET`, `EMAIL_FROM`,
  `GOOGLE_PLACES_API_KEY`, `LEAD_NOTIFY_EMAIL` and `RESEND_API_KEY`. CI sets `DATABASE_URL`,
  `ORIGIN` and `SEND_ONLY_TO` per pull request; previews have no cron, webhook or Twilio secrets.
  `SEND_ONLY_TO` is `@customersfly.com`: a preview runs on a copy of production's guests with the
  live Resend key, so it emails our own domain and refuses everyone else (a guest's row settles
  failed with that reason, and a sign-in code for any other address is never sent). A base change
  reaches only Previews created afterwards; re-set it on an open PR with
  `npx wrangler preview secret put <NAME> --name pr-<number>`.
- Set matching `CRON_SECRET` values on both Workers. Target URLs and local testing are in the
  [cron guide](../workers/cron/README.md).
- Set `LEAD_NOTIFY_EMAIL` for internal notifications and `GOOGLE_PLACES_API_KEY` for restaurant
  lookup and review-count refreshes. Blank values disable those functions.

The minute-by-minute drain keeps the database active. Check database capacity and billing outside
the app: its job-health checks cannot report a database outage. Check Twilio delivery logs and
configure a spend alert; the app receives no SMS delivery events.

## Restaurant checklist

The in-app `/admin/handbook` is the detailed operator guide.

1. **Create:** `/admin` → **New restaurant**. Search Google first, then verify the slug, timezone,
   postal address, review link, reply-to, redemption mode and ordering URL. Both links must be full
   http(s) addresses. Use a general ordering page as the fallback; individual gifts can have their
   own links. The slug is permanent.
2. **Check offers:** enter the first welcome gift and optional POS code. Creation also enables
   birthdays with the welcome wording but no copied code. Confirm both offers with the restaurant;
   subsequent edits are through **Owner view → Campaigns**.
3. **Invite:** **Manage → Owner access → Invite owner**. An existing owner can gain another
   restaurant; an admin address cannot be invited as an owner. The invite links to code-based login.
4. **Print:** **QR & print** provides SVG/PNG downloads and a table-card prompt. Design the
   half-Letter PDF outside the app, upload it, and scan the printed code. Partner codes have their
   own cards and permanent keys.
5. **Verify:** clear the console's setup gaps, test a signup with an inbox and phone you control,
   check message delivery and the owner's results, and review **Scheduled jobs**. Demonstrate
   in-store redemption to staff using the demo. Google review figures start with the first
   successful scheduled reading, not necessarily on creation day.
6. **Hand over:** give the owner their login address and printed cards. Show **Settings**,
   **Campaigns** and downloads. Explain the enabled texts, per-message cost, and that STOP affects
   every restaurant using the shared number. Reminder texts start off; welcome, birthday and
   welcome review-request texts start on.

For daily checks, failed sends, opt-outs and pausing, use the handbook. For migrations and
deployment, use the [README](../README.md#schema-changes).
