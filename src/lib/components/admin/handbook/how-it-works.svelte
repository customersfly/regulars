<script lang="ts">
  import Callout from './callout.svelte';

  /**
   * What CustomersFly does, for somebody who has to explain it on the phone.
   *
   * Ordered so each topic is answerable from the one above it: the loop, then
   * what the one signal in it actually proves, then what moves it while nobody
   * is looking, then the two channels it moves on, then who is allowed to
   * touch any of it.
   */
</script>

<div class="flex flex-col gap-8">
  <div class="flex flex-col gap-3">
    <h4
      id="the-loop"
      data-handbook-anchor
      class="scroll-mt-24 text-base font-semibold tracking-tight"
    >
      The loop
    </h4>
    <p>
      A guest scans the code on the table and lands on the restaurant's own signup page at
      <code class="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">/{'{slug}'}/vip</code>.
      They give their name, email and phone — phone is required, birthday is optional — and tick one
      consent box that covers both channels.
    </p>
    <p>
      Submitting writes a customer row, issues one offer with its own unguessable token, and sends
      the welcome message on both channels straight away: the tracked link, plus the promo code when
      the offer carries one. The welcome campaign can hold an ordered set of up to five offers, and
      then the guest gets <strong>a choice</strong>: the message lists every one and the guest
      <strong>picks one</strong>. The first button they tap on any offer is the pick, and the others
      are gone for good. It stays one link and one message: what tapping
      <code class="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">/go/{'{token}'}</code>
      does follows how the restaurant was set up — <strong>online</strong>,
      <strong>in store</strong>
      or <strong>both</strong>:
    </p>
    <ul class="ml-5 flex list-disc flex-col gap-1.5">
      <li>
        <strong>Online</strong> — the link records the click and redirects the guest to the restaurant's
        own online-ordering site with the code in hand. No page, nothing for staff to do. The restaurant's
        POS is what honours the code; we never see the order. A guest who still has a choice to make gets
        the page instead, with an order button per offer — jumping straight to the first would pick for
        them. Once they have picked, the link goes straight to their pick.
      </li>
      <li>
        <strong>In store</strong> — the link opens a hosted offer page, a ticket per offer until the
        guest picks. The guest taps <strong>Redeem in store</strong> on one, confirms they are in front
        of staff, and that ticket becomes a screen for staff: the gift, the code for the till, and a countdown
        from ten minutes. That tap is also the pick, so the other tickets disappear. A second tap is refused.
        A live countdown means it just happened; a settled "Redeemed on" badge means the gift is spent.
      </li>
      <li>
        <strong>Both</strong> — the same tickets with both buttons. Whichever button the guest taps first,
        on whichever offer, is the pick; they can still redeem their pick in store after ordering it online,
        but never a different offer.
      </li>
    </ul>
    <p>
      Two follow-ups hang off those two signals — the click and the redemption — and only off them:
    </p>
    <ul class="ml-5 flex list-disc flex-col gap-1.5">
      <li>
        A <strong>reminder</strong> four days after the offer was issued, to a guest who has done neither
        — which, with a set, is a guest who has not picked yet. It lists the offers again and asks them
        to pick one.
      </li>
      <li>
        A <strong>review request</strong> one to three days after the first of the two — each is the closest
        signal we have to "they ate", and the day's delay puts the ask after the food rather than while
        the cart is still open. A guest who does both is asked once.
      </li>
    </ul>
    <p>
      <strong>Offers never expire</strong> — there is no window to explain at handover, and nothing
      takes one back off a guest. An owner can <strong>retire</strong> an offer, which stops it
      going out to new guests and leaves it on the page of any guest still choosing. An offer the
      owner
      <em>adds</em> reaches a returning guest who has not picked yet, never one who has. An in-store redemption
      marks the gift used; it does not free the guest's slot for a second welcome offer, and there is
      deliberately no staff login and no code to type at the counter — the safeguard that staff saw the
      tap is the page's copy and the countdown, nothing technical.
    </p>
    <p>
      The fastest way to hold all of this at once is to walk it as a guest. The
      <a class="font-medium underline underline-offset-4" href="/demo">public demo</a>
      plays every role in the loop in a few minutes, and sends real messages to the address and number
      entered.
    </p>
  </div>

  <div class="flex flex-col gap-3">
    <h4
      id="what-we-measure"
      data-handbook-anchor
      class="scroll-mt-24 text-base font-semibold tracking-tight"
    >
      What a click or a redemption proves, and what it does not
    </h4>
    <p>
      The first click on an offer's link is stamped once, enforced at the database level. Later taps
      still redirect the guest, and move nothing. Prefetches are not clicks — a
      <code class="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">HEAD</code>
      request, or one carrying a prefetch header, skips the stamp — though for an online-only restaurant
      a security scanner issuing a plain
      <code class="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">GET</code>
      is indistinguishable from a guest and does count. On the hosted offer page both doors are button
      presses, so nothing that merely fetches the page counts.
    </p>
    <p>
      An in-store redemption is stamped once too, and it proves a tap in front of staff — not a
      sale, and not that staff honoured it. A guest who taps it alone at home has spent a gift
      nobody served; the page warns them before the tap and cannot stop them.
    </p>
    <p>
      There is <strong>deliberately no revenue figure anywhere in the product</strong>. The order is
      placed on the restaurant's own site, which we never see, and a modelled number with nothing
      measured underneath it is a promise the dashboard cannot keep. The click is the honest
      boundary of what we can attest to, and it is worth saying so plainly to an owner who asks for
      dollars rather than letting the dashboard imply we chose not to bother.
    </p>
  </div>

  <div class="flex flex-col gap-3">
    <h4
      id="the-schedules"
      data-handbook-anchor
      class="scroll-mt-24 text-base font-semibold tracking-tight"
    >
      The three schedules
    </h4>
    <p>
      A separate worker drives everything that is not triggered by a guest. There are three
      schedules and they do different work:
    </p>
    <ul class="ml-5 flex list-disc flex-col gap-1.5">
      <li>The <strong>message sequence</strong>, hourly — reminders and review requests.</li>
      <li>
        <strong>Birthdays</strong>, hourly — each restaurant becomes due at 9am in its own timezone,
        which is what lets one hourly job serve every zone.
      </li>
      <li><strong>One-time campaigns</strong>, every minute — the broadcast drain.</li>
    </ul>
    <p>
      <strong>Welcome messages are not on any of them.</strong> The signup itself sends the welcome email
      and text, so an overdue job means no reminders and no review requests for anyone while welcomes
      keep going out exactly as before. That is the single most useful thing to know when an owner reports
      that "the emails stopped".
    </p>
    <p>
      Each job writes a heartbeat on every successful run, because a job that stops firing writes
      nothing at all — no failed rows, nothing to retry — and would otherwise be invisible. Each
      also checks another job for staleness, since a job cannot notice its own silence. That ring is
      why the
      <a class="font-medium underline underline-offset-4" href="/admin">Scheduled jobs</a>
      card exists on the console's front page: it is the last trigger left when all three have stopped
      together.
    </p>
    <Callout tone="note" title="Previews do not run the schedules, and do not text">
      No cron points at a preview deployment, and the SMS credentials are deliberately left unset
      there — a text is skipped before any spend is charged and the welcome email goes out as
      normal. Neither is a misconfiguration to report. Anything time-based has to be checked against
      production.
    </Callout>
  </div>

  <div class="flex flex-col gap-3">
    <h4
      id="channels"
      data-handbook-anchor
      class="scroll-mt-24 text-base font-semibold tracking-tight"
    >
      Email and text are not equally certain
    </h4>
    <p>
      Every guest message on either channel is recorded in one ledger, naming its campaign and its
      stage. The two channels do not report back equally, and reading them as though they did is the
      most common way to misdiagnose a delivery complaint.
    </p>
    <ul class="ml-5 flex list-disc flex-col gap-1.5">
      <li>
        <strong>Email</strong> has a webhook. Delivery, bounces and complaints are folded back onto the
        row, so a message a mailbox rejected reads as failed here.
      </li>
      <li>
        <strong>Text has no webhook, deliberately.</strong> Twilio accepting the message is all the
        ledger ever learns, so a row can read
        <code class="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">sent</code>
        for a text a carrier silently dropped.
      </li>
    </ul>
    <p>
      Every restaurant texts from <strong>one shared verified toll-free number</strong>. That is why
      every text leads with the restaurant's name — the brand line is the only identification a
      guest gets — and it has one consequence worth stating at every handover:
      <strong>
        a guest who replies STOP to one restaurant has stopped hearing from every restaurant on the
        number
      </strong>, not only theirs. Texts also cost money per message, and spend is capped per
      restaurant per day and globally per day.
    </p>
  </div>

  <div class="flex flex-col gap-3">
    <h4 id="roles" data-handbook-anchor class="scroll-mt-24 text-base font-semibold tracking-tight">
      Who can do what
    </h4>
    <ul class="ml-5 flex list-disc flex-col gap-1.5">
      <li>
        <strong>Guest</strong> — no account. Signs up, receives an offer, orders through its tracked link.
      </li>
      <li>
        <strong>Restaurant owner</strong> — an account created by an admin, which may hold several restaurants.
        Sees the dashboard of every restaurant they hold and nothing else.
      </li>
      <li>
        <strong>CustomersFly administrator</strong> — created by hand, directly in the database, and
        belonging to no restaurant. Reaches every restaurant through this console, and opens any
        restaurant's owner dashboard at the <em>same</em> URL its owner uses rather than through a copy
        of it.
      </li>
    </ul>
    <p>
      <strong>No account has a password.</strong>
      <a class="font-medium underline underline-offset-4" href="/login">Signing in</a>
      is a six-digit code emailed on request, for owners and admins alike. Inviting an owner is therefore
      just creating their account and emailing them a link to that form — there is no invitation token,
      and a forwarded invite grants nothing, because signing in still requires reading a code sent to
      that owner's inbox.
    </p>
    <p>
      <strong>Nobody can sign themselves up.</strong> There is no registration form anywhere: CustomersFly
      provisions every account, which is what makes the next section a written procedure rather than a
      product surface.
    </p>
  </div>
</div>
