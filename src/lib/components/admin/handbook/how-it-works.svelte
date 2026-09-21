<script lang="ts">
  import Callout from './callout.svelte';
</script>

<div class="flex flex-col gap-8">
  <div class="flex flex-col gap-3">
    <h4 id="the-loop" data-handbook-anchor class="scroll-mt-24 text-[22px] font-bold">
      The guest experience
    </h4>
    <p>
      A guest scans the restaurant's QR code, enters their name, email and phone, optionally adds
      their birthday, and consents to email and text. A new signup receives the welcome on enabled
      channels. Returning guests can have their welcome email re-sent; they get no second welcome
      text.
    </p>
    <p>
      The welcome can offer up to five gifts through one link. Expanding a gift shows its code;
      ordering online or redeeming in store selects it permanently. The restaurant's mode decides
      which actions are available:
    </p>
    <ul class="ml-5 flex list-disc flex-col gap-1.5">
      <li>
        <strong>Online:</strong> one gift goes straight to its ordering destination. Multiple gifts open
        a choice page.
      </li>
      <li>
        <strong>In store:</strong> the guest confirms redemption in front of staff. The screen shows a
        ten-minute countdown, then a dated redeemed badge. The gift cannot be redeemed again.
      </li>
      <li>
        <strong>Both:</strong> the guest can use both actions on their chosen gift, but cannot switch
        gifts.
      </li>
    </ul>
    <p>
      Offers never expire. Retiring a gift stops new issuance without withdrawing it from guests. A
      returning guest who has not picked can receive newly added welcome choices; a guest who has
      picked keeps that gift. Real offer links arrive in messages only.
    </p>
    <p>
      Use the <a class="font-medium underline underline-offset-4" href="/demo">public demo</a>
      to try both actions and show staff the redemption screen. It sends real welcome messages when the
      providers are configured.
    </p>
  </div>

  <div class="flex flex-col gap-3">
    <h4 id="what-we-measure" data-handbook-anchor class="scroll-mt-24 text-[22px] font-bold">
      What the results mean
    </h4>
    <p>
      A link click records an online redirect, not a completed order. An in-store redemption records
      the guest's tap, not staff approval: the guest could tap at home despite the confirmation.
      Each action is counted once per offer. Neither proves a sale, and the dashboard reports no
      revenue.
    </p>
    <p>
      Hosted-page buttons require a submit, so merely opening the page does not count. Direct online
      redirects ignore HEAD and prefetch requests, but a scanner's ordinary GET can count as a
      click. Google review figures show changes in the restaurant's total, without attributing
      reviews to our requests.
    </p>
  </div>

  <div class="flex flex-col gap-3">
    <h4 id="the-schedules" data-handbook-anchor class="scroll-mt-24 text-[22px] font-bold">
      The three schedules
    </h4>
    <ul class="ml-5 flex list-disc flex-col gap-1.5">
      <li>
        <strong>Message sequence, hourly:</strong> reminders for unused offers aged 4-7 days; referral
        invites 1-3 days after a guest who joined at the restaurant first uses their welcome offer; review
        requests in that same slot for everyone else, or 7-10 days after first use for a guest who was
        invited to refer, when a Google review link exists; and referral rewards, within the hour of a
        referred friend using their welcome gift.
      </li>
      <li>
        <strong>Birthdays, hourly:</strong> offers from 9am in the restaurant's timezone, at most once
        per guest per year. Missed birthdays are not carried into the next day.
      </li>
      <li>
        <strong>One-time campaigns, every minute:</strong> sends the next batch of a running campaign.
      </li>
    </ul>
    <p>
      Welcome messages send during signup, independently of these jobs. Demo follow-ups are
      previews; the demo receives no scheduled follow-ups or birthdays. Check each job separately on
      the console's <a class="font-medium underline underline-offset-4" href="/admin"
        >Scheduled jobs</a
      > card.
    </p>
    <Callout tone="note" title="Previews have no automatic schedules or texts">
      Preview deployments have no cron and leave SMS credentials unset. Developers can invoke job
      endpoints in a test environment; configured email providers can still send real mail.
    </Callout>
  </div>

  <div class="flex flex-col gap-3">
    <h4 id="channels" data-handbook-anchor class="scroll-mt-24 text-[22px] font-bold">
      Email and text
    </h4>
    <p>
      Email delivery, bounces and complaints update the send record. Text has no delivery callback:
      <strong>sent means Twilio accepted it</strong>, and a carrier may still drop it. Use Twilio's
      logs to investigate delivery.
    </p>
    <p>
      All restaurants share one toll-free sender. Every text starts with the restaurant's name,
      costs money per message and counts toward restaurant and platform limits.
      <strong>A guest's STOP blocks texts from every restaurant on that number.</strong>
      Email opt-outs affect that restaurant's email list independently.
    </p>
  </div>

  <div class="flex flex-col gap-3">
    <h4 id="roles" data-handbook-anchor class="scroll-mt-24 text-[22px] font-bold">
      Who can do what
    </h4>
    <ul class="ml-5 flex list-disc flex-col gap-1.5">
      <li><strong>Guests:</strong> join and use offers without an account.</li>
      <li>
        <strong>Owners:</strong> access their restaurants' results, settings and campaigns. One account
        can hold several restaurants.
      </li>
      <li>
        <strong>Admins:</strong> provision restaurants and owners, manage operations, and open every owner
        dashboard through Owner view.
      </li>
    </ul>
    <p>
      Owners and admins <a class="font-medium underline underline-offset-4" href="/login">sign in</a
      >
      with an emailed six-digit code. There are no passwords or public account registration. An invitation
      links to the login form; forwarding it does not grant access to the recipient's inbox.
    </p>
  </div>
</div>
