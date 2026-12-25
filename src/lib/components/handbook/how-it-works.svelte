<script lang="ts">
  import Callout from './callout.svelte';
  import Journey from './journey.svelte';
  import Topic from './topic.svelte';
</script>

<div class="flex flex-col gap-8">
  <Topic id="the-loop" title="The guest experience">
    <p>
      A guest scans the restaurant’s QR code, enters their name, email and phone, optionally adds
      their birthday, and consents to email and text. A new signup receives the welcome on the
      enabled channels. A returning guest gets the welcome email again, never a second welcome text.
    </p>
    <p>
      The welcome can offer up to five gifts through one link. Expanding a gift shows its code;
      ordering online or redeeming in store selects it permanently. The restaurant’s redemption mode
      decides which actions are available:
    </p>
    <ul>
      <li>
        <strong>Online:</strong> one gift goes straight to its ordering destination. Several gifts,
        or a phone number for orders, open a page instead: the online door and, with a number, a
        Call to order door that dials it. A restaurant with a number and no ordering site offers the
        call alone.
      </li>
      <li>
        <strong>In store:</strong> the guest confirms the redemption in front of staff. The screen
        shows the gift, its code and a ten-minute countdown for staff, then a dated “Enjoyed” stamp.
        The gift cannot be redeemed again.
      </li>
      <li>
        <strong>Both:</strong> the guest can use every door on their chosen gift (online, call where
        a number is set, in store), but cannot switch gifts.
      </li>
    </ul>
    <p>
      Offers never expire. Retiring a gift stops it being offered without taking it from guests who
      hold it. A returning guest who has not picked yet can receive newly added welcome choices; a
      guest who has picked keeps that gift. Real offer links arrive in messages only.
    </p>
    <p>
      Use the <a href="/demo">public demo</a> to try both actions and show staff the redemption
      screen. It sends real welcome messages when the providers are configured.
    </p>
  </Topic>

  <Topic id="the-journey" title="From scan to review">
    <p>
      The guest experience above, laid out as one guest’s timeline: three ways in, one signup, then
      each text in the order it can arrive. Every text opens with the restaurant’s name and ends
      with a STOP notice. The scheduled ones are sent by the hourly job, once the schedule is on, so
      each can land up to an hour after its window opens. Demo restaurants get the welcome only.
    </p>
    <Journey />
    <Callout tone="note" title="Partner guests are the one exception">
      A guest who came through a partner’s code gets the welcome, the reminder, the review request
      and the birthday text like anyone else, but never a referral invite. Attribution is fixed at
      signup, so a partner guest stays one.
    </Callout>
  </Topic>

  <Topic id="what-we-measure" title="What the results mean">
    <p>
      A link click records an online redirect, not a completed order. A Call to order tap records
      that the dialer was opened, not that anyone answered, and counts as a click. An in-store
      redemption records the guest’s tap, not staff approval: the guest could tap at home despite
      the confirmation. Each action is counted once per offer. None of them proves a sale, and the
      dashboard reports no revenue.
    </p>
    <p>
      Buttons on the offer page have to be pressed, so merely opening the page counts nothing.
      Direct online redirects ignore HEAD and prefetch requests, but a link scanner’s ordinary GET
      can count as a click. Google review figures show changes in the restaurant’s total, without
      crediting any review to our requests.
    </p>
  </Topic>

  <Topic id="the-schedule" title="The schedule">
    <p>
      Welcome messages send during signup and need no schedule. Everything else that follows up is
      run by one hourly job:
    </p>
    <ul>
      <li>
        <strong>Follow-ups:</strong> reminders for unused offers 4-7 days after they went out;
        referral invites from an hour after a guest who joined at the restaurant first uses their
        welcome offer, between 9am and 9pm restaurant time and within a day; review requests 1-3
        days after first use, when a Google review link exists; and referral rewards, within the
        hour of a referred friend using their welcome gift. A use up to 30 days old still pays, so a
        restaurant that was paused or had the programme off catches up.
      </li>
      <li>
        <strong>Birthdays:</strong> offers from 9am in the restaurant’s timezone, at most once per
        guest per year. A missed birthday is not carried into the next day.
      </li>
      <li>
        <strong>Scheduled campaigns:</strong> one-time campaigns whose time has come are started,
        and campaigns that have gone quiet for ten minutes are moved on.
      </li>
      <li>
        <strong>Stale sends:</strong> a send whose provider never answered within 15 minutes is
        marked failed, so it appears under Failed sends for a person to check and send again.
      </li>
      <li>
        <strong>Review counts:</strong> with a Google Places key, one reading a day of each
        restaurant’s Google review total.
      </li>
      <li><strong>Demo clean-up:</strong> demo guests are deleted a week after they joined.</li>
      <li>
        <strong>Rate limits:</strong> the counters that limit repeated signups, sign-ins and taps
        are cleared once they are two days old.
      </li>
    </ul>
    <p>
      One-time campaigns sent now do not wait for the hour: they go through a queue, one batch at a
      time, each batch putting the next back on the queue until everyone is reached. Without a queue
      (always the case in development, or when <code>JOBS_SECRET</code> or <code>ORIGIN</code> is
      unset) the batches run straight away in the request, and the hourly job carries on with any
      guests the request had no time or provider calls for.
    </p>
    <Callout title="The schedule ships switched off">
      The jobs Worker in <code>workers/jobs/</code> holds the cron triggers, and
      <code>workers/jobs/cloudflare.config.ts</code> ships with none. Until you add the hourly
      trigger there and deploy that Worker, nothing above runs: no reminders, review requests,
      referrals, birthdays or scheduled campaigns. Welcomes and campaigns sent now still go out.
    </Callout>
    <p>
      <a href="/admin/jobs">Jobs</a> in the console shows when each job last started and last
      succeeded, what it did and the error if its last run failed, and has a button that runs the
      hourly job now. Nothing emails you when a job stops, so that page is the place to look.
    </p>
  </Topic>

  <Topic id="channels" title="Email and text">
    <p>
      Email bounces and complaints come back through the Resend webhook and update the send record;
      a complaint also unsubscribes the guest from that restaurant’s email. Text has no delivery
      callback:
      <strong>sent means Twilio accepted it</strong>, and a carrier may still drop it. Use Twilio’s
      logs to investigate delivery.
    </p>
    <p>
      Every restaurant on this deployment texts through the same Twilio Messaging Service. Every
      text starts with the restaurant’s name, costs money and counts toward the restaurant’s daily
      cap and the deployment’s.
      <strong>A guest’s STOP blocks texts from every restaurant on that sender.</strong>
      Email opt-outs apply to one restaurant’s list only.
    </p>
  </Topic>

  <Topic id="roles" title="Who can do what">
    <ul>
      <li><strong>Guests:</strong> join and use offers without an account.</li>
      <li>
        <strong>Owners:</strong> see their restaurants’ results, settings and campaigns. One account
        can hold several restaurants.
      </li>
      <li>
        <strong>Admins:</strong> set up restaurants and owners, run the console, and open every
        owner dashboard.
      </li>
    </ul>
    <p>
      Owners and admins <a href="/login">sign in</a> with an emailed six-digit code. There are no
      passwords and no public sign-up: an address that has no account is sent nothing. In
      development, with no Resend key, the code (like every other email and text) is printed in the
      terminal running the dev server.
    </p>
  </Topic>
</div>
