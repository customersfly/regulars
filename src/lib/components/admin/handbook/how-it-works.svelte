<script lang="ts">
  import Callout from './callout.svelte';
  import Journey from './journey.svelte';
  import Topic from './topic.svelte';
</script>

<div class="flex flex-col gap-8">
  <Topic id="the-loop">
    <p>
      A guest scans the restaurant’s QR code, enters their name, email and phone, optionally adds
      their birthday, and consents to email and text. A new signup receives the welcome on enabled
      channels. Returning guests can have their welcome email re-sent; they get no second welcome
      text.
    </p>
    <p>
      The welcome can offer up to five gifts through one link. Expanding a gift shows its code;
      ordering online or redeeming in store selects it permanently. The restaurant’s mode decides
      which actions are available:
    </p>
    <ul>
      <li>
        <strong>Online:</strong> one gift goes straight to its ordering destination. Multiple gifts, or
        a phone number for orders, open a page: the online door and, with a number, a Call to order door
        that dials it. A restaurant with a number and no ordering site offers the call alone.
      </li>
      <li>
        <strong>In store:</strong> the guest confirms redemption in front of staff. The screen shows a
        ten-minute staff screen with the gift, its code and a countdown, then a dated “Enjoyed” stamp.
        The gift cannot be redeemed again.
      </li>
      <li>
        <strong>Both:</strong> the guest can use every door on their chosen gift (online, call where a
        number is set, in store), but cannot switch gifts.
      </li>
    </ul>
    <p>
      Offers never expire. Retiring a gift stops new issuance without withdrawing it from guests. A
      returning guest who has not picked can receive newly added welcome choices; a guest who has
      picked keeps that gift. Real offer links arrive in messages only.
    </p>
    <p>
      Use the <a href="/demo">public demo</a>
      to try both actions and show staff the redemption screen. It sends real welcome messages when the
      providers are configured.
    </p>
  </Topic>

  <Topic id="the-journey">
    <p>
      The guest experience above, laid out as one guest’s timeline: three ways in, one signup, then
      each text in the order it can arrive. Every text opens with the restaurant’s name and ends
      with a STOP notice. The scheduled ones are sent by the hourly job, so each can land up to an
      hour after its window opens. Demo restaurants get the welcome only.
    </p>
    <Journey />
    <Callout tone="note" title="Partner guests are the one exception">
      A guest who came through a partner’s code gets the welcome, the reminder, the review request
      and the birthday text like anyone else, but never a referral invite and never the Refer a
      friend button. Attribution is fixed at signup, so a partner guest stays one.
    </Callout>
  </Topic>

  <Topic id="what-we-measure">
    <p>
      A link click records an online redirect, not a completed order. A Call to order tap records
      that the dialer was opened, not that anyone answered; it counts as a click, and the results
      page says how many clicks were calls. An in-store redemption records the guest’s tap, not
      staff approval: the guest could tap at home despite the confirmation. Each action is counted
      once per offer. None proves a sale, and the dashboard reports no revenue.
    </p>
    <p>
      Hosted-page buttons require a submit, so merely opening the page does not count. Direct online
      redirects ignore HEAD and prefetch requests, but a scanner’s ordinary GET can count as a
      click. Google review figures show changes in the restaurant’s total, without attributing
      reviews to our requests.
    </p>
  </Topic>

  <Topic id="the-schedules">
    <ul>
      <li>
        <strong>Message sequence, hourly:</strong> reminders for unused offers aged 4-7 days; referral
        invites from an hour after a guest who joined at the restaurant first uses their welcome offer,
        between 9am and 9pm restaurant time and within a day; review requests 1-3 days after first use,
        when a Google review link exists; and referral rewards, within the hour of a referred friend using
        their welcome gift. A use up to 30 days old still pays, so a restaurant that was paused or had
        the programme off catches up.
      </li>
      <li>
        <strong>Birthdays, hourly:</strong> offers from 9am in the restaurant’s timezone, at most once
        per guest per year. Missed birthdays are not carried into the next day.
      </li>
      <li>
        <strong>One-time campaigns, every minute:</strong> sends the next batch of a running campaign.
      </li>
    </ul>
    <p>
      Welcome messages send during signup, independently of these jobs. Demo follow-ups are
      previews; the demo receives no scheduled follow-ups or birthdays. <a href="/admin">/admin</a>
      opens with one line when every job ran on time, and lists each job when one is overdue or has never
      run.
    </p>
    <Callout tone="note" title="Previews have no automatic schedules or texts">
      Preview deployments have no cron and leave SMS credentials unset. Developers can invoke job
      endpoints in a test environment; configured email providers can still send real mail.
    </Callout>
  </Topic>

  <Topic id="channels">
    <p>
      Email delivery, bounces and complaints update the send record, and a complaint also
      unsubscribes the guest from email. Text has no delivery callback:
      <strong>sent means Twilio accepted it</strong>, and a carrier may still drop it. Use Twilio’s
      logs to investigate delivery.
    </p>
    <p>
      All restaurants share one toll-free sender. Every text starts with the restaurant’s name,
      costs money per message and counts toward restaurant and platform limits.
      <strong>A guest’s STOP blocks texts from every restaurant on that number.</strong>
      Email opt-outs affect that restaurant’s email list independently.
    </p>
  </Topic>

  <Topic id="roles">
    <ul>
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
      Owners and admins <a href="/login">sign in</a>
      with an emailed six-digit code. There are no passwords or public account registration. An invitation
      links to the login form; forwarding it does not grant access to the recipient’s inbox.
    </p>
  </Topic>
</div>
