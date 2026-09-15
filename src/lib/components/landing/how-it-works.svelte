<script lang="ts">
  import { reveal } from '$lib/actions/reveal';

  /**
   * The loop, with the real clock on it.
   *
   * The timings are the ones the schedules actually use: the welcome goes out at
   * signup (it is on no cron), the reminder selects offers issued four days ago
   * whose link is still untouched, and the review request follows the *click*
   * rather than the offer — one to three days after it, so the ask lands after
   * the food rather than while the cart is still open. `detail` is the piece of
   * the system each step really is, which is the difference between describing
   * a loop and showing one.
   *
   * That clock is what sets the product apart, so `when` is the only marker a
   * step carries — no icon, no ordinal. The order is already the page's order.
   */
  const steps = [
    {
      when: 'Minute one',
      title: 'They scan, they join',
      copy: 'A guest scans the code on the table and lands on your own signup page. Name, email, phone; birthday if they feel like it. One consent box covers both channels.',
      detail: 'customersfly.com/your-restaurant/vip'
    },
    {
      when: 'Minute one',
      title: 'The offer goes out',
      copy: 'Email and text at the same moment, carrying the offer, its tracked ordering link, and the promo code if it has one. Nothing is queued and nothing waits for a job to run.',
      detail: 'email + text · sent at signup'
    },
    {
      when: 'Day four',
      title: 'One nudge, and only one',
      copy: 'If the link is still untouched four days later, they get a single reminder. It goes by email unless you turn texts on for it — that switch starts off, because texts cost money.',
      detail: 'only while the link is unclicked'
    },
    {
      when: 'Whenever they tap',
      title: 'They order, on your site',
      copy: 'The link records the tap and redirects them straight to your own online-ordering site, code in hand. Your POS honours the code. We never see the order — and never take a cut of it.',
      detail: '/go/{token} → your ordering site'
    },
    {
      when: 'One to three days later',
      title: 'Then the ask',
      copy: 'A Google review request, timed off the tap rather than off the offer — the closest thing we have to "they ate", and late enough that the meal has happened.',
      detail: 'straight to your Google review link'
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
        use:reveal={80}
        class="mt-4 font-display text-[clamp(2.2rem,5vw,3.6rem)] leading-[1.06] font-semibold tracking-tight text-balance"
      >
        One loop,<br />five moments.
      </h2>
      <p use:reveal={160} class="mt-6 text-lg leading-relaxed text-pretty text-muted-foreground">
        From the code on the table to the review on Google. Every step below is a thing the system
        does on its own — the only human in it is the guest.
      </p>
      <p
        use:reveal={240}
        class="mt-8 rounded-2xl border border-dashed border-primary-ink/30 bg-primary/8 p-5 text-sm leading-relaxed text-pretty"
      >
        <span class="font-semibold">And offers never expire.</span>
        There is no "valid until", nothing to explain at handover, and nothing that retires a link sitting
        in somebody's inbox two years from now.
      </p>
    </div>

    <ol class="relative flex flex-col">
      {#each steps as { when, title, copy, detail }, i (title)}
        <!-- `--dot-y` is the dot's distance from the top of its row, centring it
             on the title's first line (leading-9, so 2.25rem tall). Narrow rows
             stack the `when` label (leading-5) and a 0.25rem gap above the
             title, which pushes it down by 1.5rem. -->
        <li use:reveal={i * 80} class="{row} [--dot-y:2.3125rem] lg:[--dot-y:0.8125rem]">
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
            <p
              class="mt-3 inline-block rounded-lg bg-muted px-2.5 py-1 font-mono text-[0.7rem] text-muted-foreground"
            >
              {detail}
            </p>
          </div>
        </li>
      {/each}

      <li class="{row} mt-2 border-t pt-8 text-sm leading-relaxed text-pretty text-muted-foreground">
        <p class="col-start-2 lg:col-start-3">
          After that, the birthday automation and any one-time campaigns you send keep the loop
          turning — the same offers, the same tracked links, the same numbers underneath.
        </p>
      </li>
    </ol>
  </div>
</section>
