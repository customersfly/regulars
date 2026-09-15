<script lang="ts">
  // The timings are the ones the schedules actually use; reconcile against
  // the handbook before changing them.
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

  // One grid for every row, the closing line included. Narrow: dot | text. Large: when | dot | text.
  const row =
    'grid grid-cols-[0.625rem_minmax(0,1fr)] gap-x-5 lg:grid-cols-[9.5rem_0.625rem_minmax(0,1fr)] lg:gap-x-6';
</script>

<section id="how-it-works" class="relative scroll-mt-24 border-t bg-card/60 py-24 sm:py-32">
  <div class="mx-auto grid w-full max-w-6xl gap-14 px-6 lg:grid-cols-[0.85fr_1.15fr] lg:gap-20">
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
        <!-- `--dot-y` centres the dot on the title's first line; narrow rows
             stack the `when` label above the title, pushing it down 1.5rem. -->
        <li class="{row} [--dot-y:2.3125rem] lg:[--dot-y:0.8125rem]">
          <p class="mt-2 hidden text-sm leading-5 font-medium text-primary-ink lg:block">
            {when}
          </p>

          <div class="relative" aria-hidden="true">
            <!-- One connector per step, skipped on the last, running to the next row's dot. -->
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
