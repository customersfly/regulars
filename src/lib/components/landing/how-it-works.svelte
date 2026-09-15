<script lang="ts">
  /**
   * The loop, with the real clock on it.
   *
   * The timings are the ones the schedules actually use: the welcome goes out at
   * signup (it is on no cron), the reminder selects offers issued four days ago
   * whose link is still untouched, and the review request follows the *tap*
   * rather than the offer — one to three days after the earlier of the click
   * and the in-store redemption, so the ask lands after the food rather than
   * while the cart is still open. Step four names both doors (decisions.md §50):
   * a restaurant with no ordering site is still a restaurant this page sells to.
   *
   * That clock is what sets the product apart, so `when` is the only marker a
   * step carries — no icon, no ordinal, no mono "detail" chip restating the copy.
   * The order is already the page's order.
   */
  const steps = [
    {
      when: 'Minute one',
      title: 'They scan, they join',
      copy: 'The card on the table opens your own signup page. Name, email, phone, and one consent box for both channels.'
    },
    {
      when: 'Same minute',
      title: 'The offer goes out',
      copy: 'Email and text, straight away, carrying the offer, its tracked link and the promo code.'
    },
    {
      when: 'Day four',
      title: 'One nudge, only one',
      copy: 'If the link is still untouched, a single reminder by email. Texts for it stay off until you turn them on.'
    },
    {
      when: 'Whenever they tap',
      title: 'They order, or show it at the counter',
      copy: 'Online, the link records the tap and drops them on your own ordering site, code in hand, for your till to honour. In store, it opens a ticket to show staff. We never see the order.'
    },
    {
      when: 'One to three days later',
      title: 'Then the ask',
      copy: 'A Google review request, timed off the tap rather than the offer, so it lands after the meal.'
    }
  ];

  // One grid for every row, the closing line included, so that line lands on
  // the text column by construction rather than by a padding that restates
  // the column widths. Narrow: dot | text. Large: when | dot | text.
  const row =
    'grid grid-cols-[0.625rem_minmax(0,1fr)] gap-x-5 lg:grid-cols-[9.5rem_0.625rem_minmax(0,1fr)] lg:gap-x-6';
</script>

<section id="how-it-works" class="relative scroll-mt-24 border-t bg-card/60 py-24 sm:py-32">
  <div class="mx-auto grid w-full max-w-6xl gap-14 px-6 lg:grid-cols-[0.85fr_1.15fr] lg:gap-20">
    <!-- The heading holds still while the loop scrolls past it, which is the
         layout saying "these five are one thing". -->
    <div class="lg:sticky lg:top-28 lg:self-start">
      <h2
        class="mt-4 font-display text-[clamp(2.2rem,5vw,3.6rem)] leading-[1.06] font-semibold tracking-tight text-balance"
      >
        One loop,<br />five moments.
      </h2>
      <p class="mt-6 text-lg leading-relaxed text-pretty text-muted-foreground">
        From the card on the table to the review on Google, every step runs on its own. The only
        human in it is the guest.
      </p>
    </div>

    <ol class="relative flex flex-col">
      {#each steps as { when, title, copy }, i (title)}
        <!-- `--dot-y` is the dot's distance from the top of its row, centring it
             on the title's first line (leading-9, so 2.25rem tall). Narrow rows
             stack the `when` label (leading-5) and a 0.25rem gap above the
             title, which pushes it down by 1.5rem. -->
        <li class="{row} [--dot-y:2.3125rem] lg:[--dot-y:0.8125rem]">
          <p class="mt-2 hidden text-sm leading-5 font-medium text-primary-ink lg:block">
            {when}
          </p>

          <div class="relative" aria-hidden="true">
            <!-- One connector per step, skipped on the last, running from this
                 dot past the row's bottom to the top of the next row's dot, so
                 the rule can only ever run between two dots. -->
            {#if i < steps.length - 1}
              <div
                class="absolute top-(--dot-y) bottom-[calc(var(--dot-y)*-1)] left-1/2 w-px -translate-x-1/2 bg-border"
              ></div>
            {/if}
            <span class="relative z-10 mt-(--dot-y) block size-2.5 rounded-full bg-primary"></span>
          </div>

          <div class="min-w-0 pb-10">
            <p class="text-sm leading-5 font-medium text-primary-ink lg:hidden">{when}</p>
            <h3
              class="mt-1 font-display text-2xl leading-9 font-semibold tracking-tight sm:text-[1.75rem] lg:mt-0"
            >
              {title}
            </h3>
            <p class="mt-2.5 leading-relaxed text-pretty text-muted-foreground">{copy}</p>
          </div>
        </li>
      {/each}

      <li
        class="{row} mt-2 border-t pt-8 text-sm leading-relaxed text-pretty text-muted-foreground"
      >
        <p class="col-start-2 lg:col-start-3">
          Offers never expire, so there is nothing to explain at the till. Birthdays and any one-off
          campaign you send run through the same links and land on the same numbers.
        </p>
      </li>
    </ol>
  </div>
</section>
