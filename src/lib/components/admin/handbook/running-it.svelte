<script lang="ts">
  import Callout from './callout.svelte';
</script>

<div class="flex flex-col gap-8">
  <div class="flex flex-col gap-3">
    <h4
      id="daily-check"
      data-handbook-anchor
      class="scroll-mt-24 text-base font-semibold tracking-tight"
    >
      Daily check
    </h4>
    <p>
      Open <a class="font-medium underline underline-offset-4" href="/admin">/admin</a>. Check
      Scheduled jobs, failed sends, setup gaps and recent signups. A drop in signups is a reason to
      check that printed cards are still visible and scannable.
    </p>
    <ul class="ml-5 flex list-disc flex-col gap-1.5">
      <li><strong>Sequence overdue:</strong> reminders and review requests may have stopped.</li>
      <li><strong>Birthdays overdue:</strong> birthday offers may be missed for the day.</li>
      <li>
        <strong>Broadcast drain overdue:</strong> running one-time campaigns may have stalled.
      </li>
    </ul>
    <p>
      Welcome messages run independently during signup. A job that has never run is shown
      separately. Production sends outage and recovery alerts when notification email is configured;
      opening this page also checks when every job has stopped. A database outage prevents the
      dashboard and these alerts from working, so check the platform consoles too.
    </p>
  </div>

  <div class="flex flex-col gap-3">
    <h4
      id="failed-sends"
      data-handbook-anchor
      class="scroll-mt-24 text-base font-semibold tracking-tight"
    >
      Failed sends
    </h4>
    <p>
      The restaurant card and Failed sends tab show the worklist count. Failed records are never
      automatically retried. Inspect the error before retrying: an uncertain provider response can
      mean the original message was accepted.
    </p>
    <p>
      Retry uses the same record and rechecks consent, pause state and whether the message is still
      appropriate. Used offers cannot receive another reminder. Stopped one-time campaigns cannot
      retry; finished campaigns can. Only one duplicate failed message is retryable. Deliberately
      skipped sends do not appear in this list.
    </p>
  </div>

  <div class="flex flex-col gap-3">
    <h4
      id="sms-reality"
      data-handbook-anchor
      class="scroll-mt-24 text-base font-semibold tracking-tight"
    >
      SMS delivery and budgets
    </h4>
    <Callout title="Check Twilio for delivery failures">
      A sent text means Twilio accepted the request. Carrier delivery failures do not update this
      app because no SMS webhook is configured. Inspect the provider's message logs and spend
      alerts.
    </Callout>
    <p>
      A Twilio opt-out response caches the blocked number. Welcome sends create no failure row for
      that response; scheduled sends settle their claimed row as skipped. Neither needs retrying.
    </p>
    <p>
      A welcome text blocked by the daily spend budget appears as failed for manual retry. Broadcast
      debt waits for budget to return. Reminders and reviews wait only within their sending windows,
      and birthday texts only until local midnight. Messages that age out do not get a later
      catch-up send.
    </p>
  </div>

  <div class="flex flex-col gap-3">
    <h4
      id="opt-outs"
      data-handbook-anchor
      class="scroll-mt-24 text-base font-semibold tracking-tight"
    >
      Opt-outs
    </h4>
    <ul class="ml-5 flex list-disc flex-col gap-1.5">
      <li>
        <strong>Email:</strong> the message's unsubscribe link removes that restaurant's email consent.
        A new signup submission sends a confirmation link; the guest must complete that flow to restore
        it.
      </li>
      <li>
        <strong>Text:</strong> Twilio handles STOP across the shared sender. Fresh signup consent can
        clear our cached opt-out, but cannot clear Twilio's block.
      </li>
    </ul>
    <p>
      Admins and owners have no control to undo a guest's STOP. The guest must re-consent through
      the messaging service. Email and text choices remain independent. A paused restaurant sends no
      resubscribe confirmation either.
    </p>
  </div>

  <div class="flex flex-col gap-3">
    <h4
      id="pausing"
      data-handbook-anchor
      class="scroll-mt-24 text-base font-semibold tracking-tight"
    >
      Pausing a restaurant
    </h4>
    <p>
      Pausing suppresses welcome, follow-up, birthday and campaign sends. Signup still records
      customers, consent and offers, but real guests receive no offer link on screen. Issued links
      remain usable. Resuming does not automatically send missed welcomes; scheduled work remains
      subject to its usual windows.
    </p>
  </div>

  <div class="flex flex-col gap-3">
    <h4
      id="broadcasts"
      data-handbook-anchor
      class="scroll-mt-24 text-base font-semibold tracking-tight"
    >
      One-time campaigns
    </h4>
    <p>
      Use Campaigns to compose an offer drop (one tracked gift per recipient) or an announcement.
      Subject and body are plain text. Preview the message and send an email-only test before
      sending now or scheduling in the restaurant's timezone.
    </p>
    <ul class="ml-5 flex list-disc flex-col gap-1.5">
      <li>The audience is fixed when sending starts, including guests who already hold offers.</li>
      <li>
        Each guest is reached only on eligible channels; an interrupted run resumes its remaining
        work.
      </li>
      <li>A finished campaign needs a new campaign to send again.</li>
      <li>
        Stopping takes effect at the next state check. It cannot recall messages or disable
        delivered links.
      </li>
      <li>SMS budget exhaustion leaves the run open until budget returns.</li>
    </ul>
    <p>
      The limit is ten campaigns per restaurant per day. Pacing targets about 100 guests per minute
      on one channel or 50 on both, subject to available budget and provider response times.
    </p>
  </div>

  <div class="flex flex-col gap-3">
    <h4
      id="records-exports"
      data-handbook-anchor
      class="scroll-mt-24 text-base font-semibold tracking-tight"
    >
      Records and exports
    </h4>
    <p>
      Customers shows guest history, consent and signup source. Offers shows chosen gifts, clicks,
      redemptions and unused offers. Both support CSV export. Exports exclude the demo and omit
      offer and unsubscribe tokens. Offer timestamps use the restaurant's timezone; customer and
      lead timestamps use UTC.
    </p>
  </div>

  <div class="flex flex-col gap-3">
    <h4 id="leads" data-handbook-anchor class="scroll-mt-24 text-base font-semibold tracking-tight">
      Demo leads and contact messages
    </h4>
    <p>
      <a class="font-medium underline underline-offset-4" href="/admin/leads">Demo leads</a>
      lists visitors who asked to be contacted about CustomersFly. Notified records our internal alert,
      not a message to the lead. An empty value means the alert was not recorded as sent.
    </p>
    <p>
      Leads are retained separately. Demo customers and their offers are purged about a week after
      signup. Contact-form messages go only to the notification inbox, write no lead record and
      receive no automatic reply. Reply to the email to answer the sender.
    </p>
  </div>

  <div class="flex flex-col gap-3">
    <h4
      id="where-the-rest-lives"
      data-handbook-anchor
      class="scroll-mt-24 text-base font-semibold tracking-tight"
    >
      Developer references
    </h4>
    <p>
      In the repository, README.md covers setup, deployment and migrations; docs/provisioning.md
      covers environment setup and the handover checklist; docs/functional-spec.md describes
      implemented behavior; docs/decisions.md records the reasons behind non-obvious constraints.
    </p>
  </div>
</div>
