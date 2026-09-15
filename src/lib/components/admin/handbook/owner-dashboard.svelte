<script lang="ts">
  import Callout from './callout.svelte';

  /**
   * The surface the restaurant is handed, described from the admin's side.
   *
   * It is here because an onboarding does not end at the last step: the next
   * conversation with that restaurant is about something on this page, and
   * "why is that number zero" is the whole of it more often than not. Every
   * one of those numbers is honest and several of them look wrong at first,
   * which is exactly the sort of thing to have read before the call rather
   * than during it.
   */
</script>

<div class="flex flex-col gap-8">
  <div class="flex flex-col gap-3">
    <h4
      id="what-they-see"
      data-handbook-anchor
      class="scroll-mt-24 text-base font-semibold tracking-tight"
    >
      What they land on
    </h4>
    <p>
      An owner signs in and lands on
      <code class="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">/dashboard/{'{slug}'}</code
      >.
      That is the same URL an admin opens from the restaurant's band, not a copy of it. An account holding several
      restaurants gets
      <a class="font-medium underline underline-offset-4" href="/dashboard">a chooser</a>
      first, which is what an admin sees too, since an admin is an owner of every restaurant there.
    </p>
    <p>
      The page is deliberately short: <strong>a few numbers, then a chart for each</strong>. Which
      numbers follows the restaurant's redemption mode: a tile and a chart for each door its links
      have, so an online restaurant sees four tiles and one with both doors sees five. Each tile is
      a lifetime total with the change across the selected period beneath it:
    </p>
    <ul class="ml-5 flex list-disc flex-col gap-1.5">
      <li>Total VIP signups.</li>
      <li>
        Link clicks: <strong>welcome</strong> offers whose tracked ordering link was used at least once.
        Online and both.
      </li>
      <li>
        In-store redemptions: welcome gifts the guest redeemed in front of staff. In store and both.
      </li>
      <li>
        The rate, captioned with what it is a rate <em>of</em>: click-through rate for an online
        restaurant ("X of Y welcome offers sent"), redemption rate at a counter, and
        <strong>offer use rate</strong> (used through either door, each guest counted once) when the
        restaurant has both.
      </li>
      <li>Google reviews now, with the starting count and the net new.</li>
    </ul>
    <Callout tone="note" title="The chooser and the console count more clicks than Results">
      The tiles follow the welcome offer alone, so the funnel stays a welcome story once birthdays and
      one-time campaigns issue offers too. The <code>/dashboard</code> chooser and the console's restaurant
      cards count clicks across <em>every</em> offer and say "all offers" beside the number. An owner
      comparing the two is not looking at a bug.
    </Callout>
    <p>
      One time-range control (7, 30 or 90 days) scopes the whole block below the tiles: the
      deltas, the sparklines and the charts. The charts are <strong>link clicks</strong>, by the day
      the first click landed, <strong>in-store redemptions</strong> by the day of the tap, and
      <strong>new Google reviews</strong>, plotted as the
      <em>gain</em> across the period rather than the running total. Seven and thirty days are
      grouped by day, ninety by week. Every chart carries a <strong>View as table</strong> twin, so no
      figure on the page is reachable only by hovering.
    </p>
  </div>

  <div class="flex flex-col gap-3">
    <h4
      id="the-numbers"
      data-handbook-anchor
      class="scroll-mt-24 text-base font-semibold tracking-tight"
    >
      The two formulas, and what is deliberately missing
    </h4>
    <p>
      Click-through rate is offers clicked divided by offers issued; the offer use rate is offers
      clicked or redeemed, each counted once, divided by offers issued. Net new reviews is the
      current count minus the starting count. That is the whole of the arithmetic.
    </p>
    <p>
      <strong>Offers whose link was never used stay in the denominator.</strong> Removing them would
      make the rate <em>rise</em> the more guests ignored their offer, which is the opposite of what the
      number is for. Worth having ready, because it is the first thing an owner proposes when the rate
      disappoints them.
    </p>
    <p>Two figures are absent on purpose, and neither is an oversight to apologise for:</p>
    <ul class="ml-5 flex list-disc flex-col gap-1.5">
      <li>
        <strong>Revenue.</strong> The order happens on the restaurant's own site. There is nothing to
        count.
      </li>
      <li>
        <strong>Review-link clicks.</strong> Measuring them means switching on click tracking at the domain
        level, which would rewrite the links in every email we send for every restaurant, including the
        unsubscribe link, whose clicks would then read as engagement. The dashboard omits the figure rather
        than showing a permanent zero, which would read as "nobody clicks our links" instead of "we do
        not measure this".
      </li>
    </ul>
  </div>

  <div class="flex flex-col gap-3">
    <h4
      id="review-baseline"
      data-handbook-anchor
      class="scroll-mt-24 text-base font-semibold tracking-tight"
    >
      Why the review numbers start at zero
    </h4>
    <p>
      Review totals refresh automatically, once a day, on the scheduled run, read from Google
      through the place ID stored at provisioning. Nobody types them in, and the figures are as of
      the last refresh rather than live.
    </p>
    <Callout tone="note" title="Net new appears from the second day onward, not the first">
      The first reading is that restaurant's baseline. Until a second one exists there is no gain to
      report, and the dashboard says it is tracking rather than showing a zero. An owner shown their
      dashboard on handover day will see this, and it is much better heard from us in advance.
    </Callout>
    <p>
      Because the readings are snapshots of a running total rather than events, the review chart
      states its own gaps instead of filling them: a day with no reading holds the previous level, a
      period before the first reading of all is <em>unknown</em> rather than zero, and a count that
      falls (a guest deleted their review) is shown falling. A range whose <em>opening</em> level was
      never read is not charted at all; the reader is told there is not enough history yet and pointed
      at a shorter range, which for the same restaurant will often still draw.
    </p>
  </div>

  <div class="flex flex-col gap-3">
    <h4
      id="owner-editable"
      data-handbook-anchor
      class="scroll-mt-24 text-base font-semibold tracking-tight"
    >
      What an owner can change
    </h4>
    <p>
      Their Settings page edits exactly four values. Everything else on it reports, including how
      their guests redeem (online, in store or both), which the page states and says to ask us to
      change: it changes what every link already in guests' inboxes does, so it is set by us.
    </p>
    <ul class="ml-5 flex list-disc flex-col gap-1.5">
      <li>
        The <strong>ordering site link</strong>: where the online door of every offer link sends their
        guests, unless an offer carries a link of its own (each offer can, from Campaigns: an item page,
        or a POS link that applies the discount). An in-store-only restaurant has no such door and the
        field is optional for it.
      </li>
      <li>
        The <strong>reply-to address</strong>: where a guest who replies to any of those emails lands.
        The page shows them the From and Reply-To pair and warns when it is empty.
      </li>
      <li>
        The <strong>logo</strong>: upload, replace or remove. It appears on the signup page and at the
        top of every guest email at a fixed height in its own proportions, so a wide wordmark stays
        wide and a square mark stays square; without one, both show the restaurant's initial.
      </li>
      <li>
        The <strong>ink</strong> their guest pages are printed in: one of eight measured colours for
        the restaurant's name, monogram and gift lines on the signup page, the gift ticket and the
        email-preference pages. The paper stays cream for everyone, and emails are not recoloured.
      </li>
    </ul>
    <p>
      They also own the welcome offers, from Campaigns rather than Settings. That covers each offer's wording,
      promo code and link, and the <strong>set</strong>: adding one (up to five), ordering them, and
      retiring one when a season ends. A retired offer stops going out to new guests, keeps its
      figures, and can be sent again; the last one cannot be retired, since a signup page with
      nothing to issue is a broken signup page. None of this is editable on the console's restaurant
      page after creation: an admin changing an offer, the ordering site, the reply-to address or
      the logo does it here, through Owner view. The name, postal address, timezone, Google review
      link and redemption mode stay with us. The slug is nobody's.
    </p>
  </div>

  <div class="flex flex-col gap-3">
    <h4
      id="owner-campaigns"
      data-handbook-anchor
      class="scroll-mt-24 text-base font-semibold tracking-tight"
    >
      Their campaigns, which are also ours
    </h4>
    <Callout tone="note" title="There is one campaigns page, at the owner's URL">
      <code class="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">
        /dashboard/{'{slug}'}/campaigns
      </code>
      is where an admin edits a restaurant's campaigns too, reached from
      <strong>Owner view</strong> in the restaurant's band. There is no admin twin of it; do not go looking
      for one under this console.
    </Callout>
    <p>
      The page holds the always-on automations and the one-time campaigns. Each automation has its
      own page carrying its results: offers sent, links clicked, in-store redemptions where the
      restaurant has that door, and the rate, plus a <strong>By offer</strong> table once it has
      ever offered more than one, which is where "do guests pick the dessert or the starter" gets
      answered. Offered counts the guests who had each to choose and Picked the guests who took it,
      so Picked adds up to the guests who used their welcome gift. The page also carries a preview of
      <strong>every message it sends</strong>, rendered by the same template functions the real send
      calls. Email is shown as a guest's client would render it; text as a message bubble with its
      segment count measured against a real-length link. A stage whose text channel is off says so
      rather than showing a message that will not be sent.
    </p>
    <p>Where the text switches start:</p>
    <ul class="ml-5 flex list-disc flex-col gap-1.5">
      <li><strong>Welcome text</strong>: on, for every restaurant.</li>
      <li><strong>Review request text</strong>: on.</li>
      <li><strong>Birthday text</strong>: on.</li>
      <li>
        <strong>Reminder texts</strong>: off. One switch each on the welcome and birthday pages.
      </li>
      <li><strong>One-time campaigns</strong>: off, chosen per campaign in the composer.</li>
    </ul>
    <p>
      Turning a text switch <em>on</em> is confirmed first, because it starts spending money and
      because STOP is shared across restaurants; turning one off is not. The confirmation names the
      audience that switch actually reaches, and those differ sharply:
      <strong>the welcome text fires at signup, so it reaches nobody already on the list</strong>,
      while flipping the reminder or review switches owes a text to every guest already inside those
      windows on the very next hourly pass.
    </p>
    <p>
      A <strong>paused</strong> restaurant sends nothing, and its campaigns page leads with that rather
      than leaving "Active" over mail that is not moving.
    </p>
  </div>

  <div class="flex flex-col gap-3">
    <h4
      id="owner-qr"
      data-handbook-anchor
      class="scroll-mt-24 text-base font-semibold tracking-tight"
    >
      Their printable files
    </h4>
    <p>
      The owner's dashboard carries their signup QR code, shown with the address it opens and
      downloadable as a print-ready PNG, and their <strong>table card PDF</strong> as a download whenever
      one has been made.
    </p>
    <p>
      The card is a <strong>download only</strong>. It is designed outside the app and uploaded by
      an admin, so there is nothing there for an owner to upload and no way for them to replace one;
      a restaurant that has not had a card made yet is told so rather than shown a control that
      would promise a step it cannot take. If they want a different card, that is a request to us.
    </p>
    <p>
      Reprints are not. The slug never changes, so a code printed today keeps working forever, and
      an owner replacing a card that got spilled on already has the file.
    </p>
    <p>
      A restaurant with <strong>partner codes</strong> sees the live ones on its Campaigns page:
      each partner's signups, how many of those guests used their gift, the code as a PNG and the
      window card once one has been made. Nothing there is editable (the key is printed and the
      card is ours to design), so a new partnership is a request to us. Their results page gains a
      <strong>Signups by source</strong> table under the charts, following the range control like everything
      else below the tiles.
    </p>
  </div>
</div>
