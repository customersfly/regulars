<script lang="ts">
  import Callout from './callout.svelte';

  /**
   * Everything after the fourth step of an onboarding.
   *
   * Ordered by how often it comes up rather than by subject: the check that
   * catches most things, then the two worklists nothing drains on its own,
   * then the failures the system cannot report to itself at all.
   */
</script>

<div class="flex flex-col gap-8">
  <div class="flex flex-col gap-3">
    <h4
      id="daily-check"
      data-handbook-anchor
      class="scroll-mt-24 text-base font-semibold tracking-tight"
    >
      The check that takes a minute
    </h4>
    <p>
      <a class="font-medium underline underline-offset-4" href="/admin">/admin</a>, top to bottom.
    </p>
    <p>
      <strong>Scheduled jobs first.</strong> Each of the three records itself there on every
      successful run, so silence is the only sign one has stopped — nothing else would show it. A
      job reading <em>Overdue</em> means no reminder and no review request is going out for anyone, at
      any restaurant, while welcome messages keep flowing as normal. A job that has never run is shown
      as such rather than as an outage, which is simply the state of a fresh database. CustomersFly is
      emailed when a job goes quiet and again when it recovers, so this card is a confirmation rather
      than the alarm — except when all three have stopped together, which is the one case only a human
      opening this page can catch.
    </p>
    <p>
      Then the restaurants themselves: the <strong>Setup</strong> line on each card, and the
      seven-day signup figure beside it. A restaurant that was <em>Ready</em> last week and has taken
      no signups since is a QR code that fell off the table, and that is not a failure any part of the
      system can report.
    </p>
  </div>

  <div class="flex flex-col gap-3">
    <h4
      id="failed-sends"
      data-handbook-anchor
      class="scroll-mt-24 text-base font-semibold tracking-tight"
    >
      Failed sends, and why nothing retries itself
    </h4>
    <p>
      Each restaurant has a <strong>Failed sends</strong> tab, and its count rides that tab from every
      page of the restaurant so it cannot be urgent while the page being read says nothing. The
      same count sits on the restaurant's card on the console's front page, so you do not have to
      open each restaurant to find the one with a problem.
    </p>
    <p>
      <strong>Nothing is ever retried automatically.</strong> A failed row deliberately blocks the hourly
      job from trying that stage again, which is what makes the list a worklist: the guest belongs to
      a human's decision rather than to a loop that would keep failing quietly.
    </p>
    <p>
      A retry re-sends the same message on the same record — never a second one — and re-checks
      everything the original send checked, because the world moved while it sat there. The guest
      may have opted out since, or used their gift: a reminder for an offer that has since been
      clicked or redeemed in store is moot, and a review request for one that never was has no visit
      to ask about.
    </p>
    <p>Three cases the page will refuse, each for a reason:</p>
    <ul class="ml-5 flex list-disc flex-col gap-1.5">
      <li>
        A failed recipient of a <strong>stopped</strong> one-time campaign cannot be retried — stopping
        one promises that nobody else is mailed from it. A failure from a campaign that merely finished
        can.
      </li>
      <li>
        When the same message failed more than once — a guest who submitted the signup form twice —
        exactly one of the records is retryable and the others say so. Retrying each would send the
        same offer twice.
      </li>
      <li>
        Sends that were deliberately <strong>skipped</strong> are not failures and are not listed at all.
      </li>
    </ul>
  </div>

  <div class="flex flex-col gap-3">
    <h4
      id="sms-reality"
      data-handbook-anchor
      class="scroll-mt-24 text-base font-semibold tracking-tight"
    >
      What SMS will not tell you
    </h4>
    <Callout title="A text reading sent is not a text that was delivered">
      There are no delivery webhooks, deliberately. Twilio accepting the message is everything the
      ledger learns, so a carrier that silently dropped it leaves a row reading
      <code class="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">sent</code>. The failures
      below are visible only in Twilio's own console, and only if somebody looks.
    </Callout>
    <p>
      Worth checking the message logs there periodically for two error codes that never reach us:
    </p>
    <ul class="ml-5 flex list-disc flex-col gap-1.5">
      <li><strong>30007</strong> — carrier filtering.</li>
      <li><strong>30032</strong> — an unverified sender.</li>
    </ul>
    <p>
      A cluster of <strong>21610</strong> is different: it is a wave of STOP replies. Those are worth
      tracing back to whichever restaurant's send triggered them, because the block applies to every restaurant
      on the shared number rather than only to that one. A 21610 writes no ledger row at all — the number
      is recorded as opted out and the send is settled as skipped, not failed.
    </p>
    <p>
      Set a <strong>usage trigger on daily spend</strong> in the Twilio console, under Monitor → Alerts.
      The app has its own caps — per restaurant per day, and globally per day — and those are the real
      ceiling, but they live in a deploy. The Twilio-side alert is what tells a human the ceiling was
      approached at all.
    </p>
  </div>

  <div class="flex flex-col gap-3">
    <h4
      id="opt-outs"
      data-handbook-anchor
      class="scroll-mt-24 text-base font-semibold tracking-tight"
    >
      Opt-outs, and which one can be undone
    </h4>
    <p>
      <strong>Email and text opt out independently.</strong> There is no single preference centre yet,
      and the two work differently enough that answering "take me off the list" wrongly is easy.
    </p>
    <ul class="ml-5 flex list-disc flex-col gap-1.5">
      <li>
        <strong>Email</strong> — the footer link and the unsubscribe header both reach
        <a class="font-medium underline underline-offset-4" href="/unsubscribe">/unsubscribe</a>,
        which governs email alone and tells the reader to reply STOP for texts. Restoring it needs
        the guest's own click through a tokenised
        <a class="font-medium underline underline-offset-4" href="/resubscribe">/resubscribe</a>
        link, because the public signup form proves nothing about who submitted it.
      </li>
      <li>
        <strong>Text</strong> — STOP is handled at the carrier layer, against the number. Re-ticking the
        consent box on the signup form does clear our record of it, which is safe because that column
        is only a cache of Twilio's own list. It does not clear an email opt-out alongside.
      </li>
    </ul>
    <Callout title="Nothing in the product can un-STOP a number">
      There is no control anywhere, for an admin or an owner, that puts a stopped number back on the
      list. Only the guest can, by texting the number again. An owner asking us to "add them back"
      has to be told to have the guest re-consent.
    </Callout>
    <p>
      One consequence to know before a guest complains: a signup submitted from an
      <em>unsubscribed</em>
      address writes nothing at all and sends one confirmation email with a resubscribe link. The page
      says "check your email" either way, deliberately, so a screen a stranger might be looking over never
      reveals that the address had unsubscribed.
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
      Pausing suppresses <strong>every</strong> automated send, the welcome offer included — a paused
      client generating mail is the opposite of what pausing means. The scheduled sequence skips paused
      restaurants for the same reason, and a one-time campaign refuses to start while it is set.
    </p>
    <p>
      What keeps working: the signup page stays live and still records the customer, their consent
      timestamps and their offer — the guest simply reaches their ordering link on screen rather
      than by message. And <strong>links already delivered keep redirecting</strong>. Pausing
      suppresses sending, not the links sitting in inboxes.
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
      Composed from the same Campaigns page, by an owner or by us. Two shapes: an
      <strong>offer drop</strong>, where every recipient gets their own tracked link, or an
      <strong>announcement</strong>, which is the message alone.
    </p>
    <p>
      Subject and body are <strong>plain text</strong> — blank lines become paragraphs, and HTML is
      never accepted. The preview renders through the same code that sends, and a
      <strong>test send to a single address</strong> is available first (email only, and not
      recorded as a guest delivery). Send now or schedule; the time is entered and shown in the
      <em>restaurant's</em> timezone whoever is composing. Pacing is roughly a hundred guests a minute
      on email, about half that when it also texts.
    </p>
    <p>Five rules that surprise people, all of them deliberate:</p>
    <ul class="ml-5 flex list-disc flex-col gap-1.5">
      <li>
        <strong>The audience is fixed when it starts.</strong> A guest who signs up mid-run gets the welcome
        sequence, not this.
      </li>
      <li>Nobody is mailed twice, however many times the drain passes over the run.</li>
      <li>
        <strong>A sent campaign is finished.</strong> Re-sending to the people who did not open it is
        a new campaign, not a resumption of this one.
      </li>
      <li>
        <strong>Stopping is not unsending.</strong> Anyone already emailed stays emailed, and links already
        delivered keep working. It stops within a few seconds.
      </li>
      <li>
        A list larger than the day's remaining SMS budget is not an error: the run stays open and
        finishes on the next day's budget.
      </li>
    </ul>
    <p>Ten one-time campaigns per restaurant per day, for owners and admins alike.</p>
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
      Each restaurant carries three record pages: <strong>Customers</strong>, with every guest's
      offer history, per-channel consent state and the partner code it joined through (<strong
        >Joined via</strong
      >, in the export too); <strong>Offers</strong>, as a clicked / redeemed in store / not used
      list of which gifts were used, through which door and when — naming the one gift a guest
      picked, once they have — and which are still sitting in inboxes; and
      <strong>Failed sends</strong>.
    </p>
    <p>
      Customers and offers export to CSV. <strong
        >Neither export carries the unsubscribe token or the offer token</strong
      > — both are live credentials for guest-facing URLs, and a spreadsheet is not where those belong.
      The demo restaurant is excluded from every export and from all real reporting.
    </p>
  </div>

  <div class="flex flex-col gap-3">
    <h4 id="leads" data-handbook-anchor class="scroll-mt-24 text-base font-semibold tracking-tight">
      Demo leads
    </h4>
    <p>
      <a class="font-medium underline underline-offset-4" href="/admin/leads">Demo leads</a>
      is a list of restaurant owners to call — somebody who walked the public demo and ticked the box
      saying they run a restaurant. The address and the number are the two controls on each row for that
      reason.
    </p>
    <p>
      The <em>notified</em> column is <strong>our</strong> alert mail, not anything the lead received.
      A row with nothing there arrived and nobody was told, which is the one failure that page reports.
    </p>
    <p>
      Leads are stored separately from demo customer data and are never purged. The demo's own
      customers, offers and clicks are purged automatically about a week after signup, so nothing a
      demo visitor enters outlives its window.
    </p>
    <p>
      <strong
        >The public contact form is the other way somebody reaches us, and it lands nowhere but the
        inbox.</strong
      >
      A message sent from
      <code class="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">/contact</code>
      is emailed to the same address list as these alerts and writes no row, so it will never appear on
      this page — the inbox is the record. Replying to that email answers the person who wrote it, and
      they are told on screen that no automatic confirmation is coming, so silence reads to them as nobody
      having answered.
    </p>
  </div>

  <div class="flex flex-col gap-3">
    <h4
      id="where-the-rest-lives"
      data-handbook-anchor
      class="scroll-mt-24 text-base font-semibold tracking-tight"
    >
      Where the rest of this is written down
    </h4>
    <p>
      In the repository, for a reader who has it open.
      <code class="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">docs/provisioning.md</code>
      is the runbook this page's onboarding section is drawn from and the longer of the two;
      <code class="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]"
        >docs/functional-spec.md</code
      >
      is the behaviour in full;
      <code class="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">docs/decisions.md</code>
      is why the awkward parts are shaped the way they are; and
      <code class="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">README.md</code>
      covers deploys and database migrations.
    </p>
    <p>
      This page is deliberately not where deployment or database procedure lives. Everything on it
      can be done from a browser signed into this console.
    </p>
  </div>
</div>
