<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import ArrowDownIcon from '@lucide/svelte/icons/arrow-down';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import TableCard from '$lib/components/landing/table-card.svelte';

  // The masthead strip: the three things a restaurant owner needs settled before
  // they will read the next paragraph. All three are load-bearing product facts —
  // the service is managed, both channels ship, and the order is placed on the
  // restaurant's own site, which is why there is nothing to install.
  const masthead = [
    { label: 'Done for you', detail: 'we set it up and run it' },
    { label: 'Email and text', detail: 'both, from day one' },
    { label: 'No POS integration', detail: 'they order where they always do' }
  ];

  // The real welcome text, assembled the way `welcomeOfferSms` assembles it:
  // brand lead, the offer, the code, the tracked link, the STOP notice. Quoted
  // here rather than paraphrased so the length on the page is the length in the
  // phone — that is the whole point of showing the segment count beside it.
  const welcomeSms =
    'Trattoria Sole VIP: Free tiramisu on your next order. Code: TIRAMISU customersfly.com/go/K3xQ8vLm Reply STOP to opt out';

  const marqueeItems = [
    'VIP signups',
    'Welcome offers',
    'Tracked ordering links',
    'Four-day reminders',
    'Review requests',
    'Birthday offers',
    'One-time campaigns',
    'Owner dashboard'
  ];

  // Thirty days of link clicks, drawn as the dashboard draws them. Hand-picked
  // rather than random so the shape is the same on the server and the client.
  const clicks = [2, 1, 3, 2, 4, 3, 5, 4, 3, 6, 5, 4, 7, 6, 8, 5, 7, 9, 6, 8];
  const peak = Math.max(...clicks);
</script>

{#snippet hop()}
  <svg
    class="hidden h-14 w-14 shrink-0 text-border xl:block"
    viewBox="0 0 56 56"
    fill="none"
    aria-hidden="true"
  >
    <path
      d="M2 42C13 42 19 14 54 14"
      stroke="currentColor"
      stroke-width="2"
      stroke-dasharray="3 8"
      stroke-linecap="round"
    />
  </svg>
{/snippet}

<section class="relative -mt-17 grain overflow-hidden pt-17">
  <!-- warm ambient background -->
  <div class="pointer-events-none absolute inset-0" aria-hidden="true">
    <div class="absolute -top-32 -right-40 size-144 rounded-full bg-primary/10 blur-3xl"></div>
    <div
      class="absolute top-1/3 -left-48 size-112 rounded-full bg-accent/60 blur-3xl dark:bg-accent/25"
    ></div>
    <div
      class="absolute inset-0 bg-[radial-gradient(var(--color-border)_1px,transparent_1px)] mask-[radial-gradient(ellipse_70%_60%_at_50%_35%,black,transparent)] bg-size-[28px_28px] opacity-[0.5]"
    ></div>
  </div>

  <div class="relative mx-auto w-full max-w-6xl px-6 pt-10 sm:pt-14 lg:pt-16">
    <!-- Masthead strip, set like the standing head of a printed menu: hairline
         rules top and bottom, three ruled cells, everything in small caps. -->
    <div use:reveal class="border-y border-border/70">
      <dl class="grid grid-cols-1 sm:grid-cols-3">
        {#each masthead as { label, detail }, i (label)}
          <div
            class={[
              // Narrow, it reads as a definition row — label left, value right.
              // Wide, the three cells stack into ruled columns instead.
              'flex items-baseline justify-between gap-3 py-2.5 sm:flex-col sm:justify-start sm:gap-1 sm:py-3',
              i > 0 && 'border-border/70 max-sm:border-t sm:border-l sm:pl-5',
              i > 0 && i < masthead.length - 1 && 'sm:pr-5'
            ]}
          >
            <dt class="text-[0.7rem] font-semibold tracking-[0.18em] uppercase">{label}</dt>
            <dd class="text-[0.7rem] tracking-wide text-muted-foreground max-sm:text-right">
              {detail}
            </dd>
          </div>
        {/each}
      </dl>
    </div>

    <div class="grid items-end gap-8 pt-10 lg:grid-cols-[1.2fr_0.8fr] lg:gap-14 lg:pt-14">
      <h1
        use:reveal={60}
        class="font-display text-[clamp(2.85rem,7vw,4.7rem)] leading-[0.98] font-semibold tracking-tight text-balance"
      >
        Turn first-time guests into
        <span class="relative inline-block whitespace-nowrap">
          <em class="text-primary-ink italic">regulars</em>
          <!-- Drawn on, once, the way a pen would. `--draw-length` and the
               dash array are the same number: the path's own length. -->
          <svg
            class="absolute -bottom-1 left-0 w-full sm:-bottom-2"
            height="14"
            viewBox="0 0 220 14"
            fill="none"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              class="animate-draw text-primary"
              style="--draw-length: 232; stroke-dasharray: 232"
              d="M3 9.5C42 3.4 96 2.4 141 5.6C170 7.7 195 10 217 5.4"
              stroke="currentColor"
              stroke-width="5"
              stroke-linecap="round"
            />
          </svg>
        </span>
      </h1>

      <div use:reveal={140} class="flex flex-col items-start gap-6 lg:pb-2">
        <p class="max-w-md text-lg leading-relaxed text-pretty text-muted-foreground">
          A code on the table collects the guest. An offer by email and text gives them a reason to
          order again. A tracked link proves they did. We run all of it; you run the restaurant.
        </p>

        <div class="flex flex-wrap items-center gap-3">
          <a
            class="group inline-flex h-13 items-center gap-2.5 rounded-full bg-primary pr-2 pl-6 text-base font-semibold text-primary-foreground shadow-lg shadow-primary/25 transition-all hover:-translate-y-0.5 hover:shadow-xl hover:shadow-primary/30"
            href="/demo"
          >
            Try the live demo
            <span
              class="flex size-9 items-center justify-center rounded-full bg-primary-foreground/15 transition-transform duration-300 group-hover:translate-x-0.5"
            >
              <ArrowRightIcon class="size-4" />
            </span>
          </a>
          <a
            class="group inline-flex h-13 items-center gap-2 rounded-full px-5 text-base font-medium text-muted-foreground transition-colors hover:text-foreground"
            href="#how-it-works"
          >
            See the loop
            <ArrowDownIcon class="size-4 transition-transform group-hover:translate-y-0.5" />
          </a>
        </div>

        <p class="text-sm text-muted-foreground/80">
          Self-guided &middot; about 3 minutes &middot; you play guest and owner
        </p>
      </div>
    </div>
  </div>

  <!-- The loop as three physical things: the card on the table, the message it
       sends, the number it moves. Connected left to right by the dashed flight
       path, which is the only decoration on this page that is not an artifact. -->
  <div class="relative mx-auto w-full max-w-6xl px-6 pt-14 pb-16 sm:pt-16 lg:pb-24">
    <!-- The three artifacts only go side by side from `xl`. Laid out in a row at
         `lg` they come to 896px of fixed widths in a 976px column, which leaves
         the card's rotated corner hanging over the page gutter. -->
    <div
      class="relative flex flex-col items-center gap-8 xl:flex-row xl:items-center xl:justify-between xl:gap-2"
    >
      <div use:reveal={200} class="shrink-0">
        <TableCard class="rotate-[-4deg] transition-transform duration-500 hover:rotate-[-1deg]" />
      </div>

      <!-- The flight path, drawn one hop at a time between the artifacts rather
           than as a single line behind them: a long path stretched over the row
           is a curve that has to miss three boxes whose widths it cannot know. -->
      {@render hop()}

      <!-- The welcome text, at its real length, with the count that decides
           what it costs. -->
      <div use:reveal={280} class="w-full max-w-sm shrink-0" aria-hidden="true">
        <div class="rounded-3xl border bg-card p-4 shadow-xl shadow-foreground/8">
          <div class="flex items-center justify-between gap-3 pb-3">
            <p class="text-xs font-semibold">Welcome text</p>
            <p class="text-[0.65rem] text-muted-foreground">sent at signup</p>
          </div>
          <div
            class="rounded-2xl rounded-bl-md bg-primary/15 px-3.5 py-3 text-[0.78rem] leading-relaxed"
          >
            {welcomeSms}
          </div>
          <div class="mt-3 flex items-center justify-between border-t pt-3">
            <p class="text-[0.65rem] text-muted-foreground">
              {welcomeSms.length} characters
            </p>
            <p
              class="rounded-full bg-primary/15 px-2 py-0.5 text-[0.65rem] font-semibold text-primary-ink"
            >
              1 segment
            </p>
          </div>
        </div>
      </div>

      {@render hop()}

      <!-- What the click does on the owner's side. -->
      <div use:reveal={360} class="w-full max-w-64 shrink-0" aria-hidden="true">
        <div class="rounded-3xl border bg-card p-5 shadow-xl shadow-foreground/8">
          <div class="flex items-center gap-2 text-primary-ink">
            <CircleCheckIcon class="size-4" />
            <p class="text-xs font-semibold text-foreground">Link clicks</p>
          </div>
          <p class="mt-2 font-display text-4xl font-semibold tracking-tight">61</p>
          <p class="mt-1 text-[0.65rem] text-muted-foreground">
            first taps only, counted once each
          </p>
          <div class="mt-4 flex h-10 items-end gap-[3px]">
            {#each clicks as value, i (i)}
              <div
                class={[
                  'flex-1 rounded-t-[2px]',
                  i >= clicks.length - 4 ? 'bg-primary' : 'bg-primary/35'
                ]}
                style="height: {(value / peak) * 100}%"
              ></div>
            {/each}
          </div>
          <p class="mt-2 text-[0.6rem] tracking-wide text-muted-foreground">Last 30 days</p>
        </div>
      </div>
    </div>
  </div>

  <!-- marquee -->
  <div class="relative border-y bg-card/60 py-3.5" aria-hidden="true">
    <div
      class="flex overflow-hidden mask-[linear-gradient(to_right,transparent,black_10%,black_90%,transparent)]"
    >
      <div class="flex w-max shrink-0 animate-marquee">
        {#each [0, 1] as copy (copy)}
          <div class="flex shrink-0 items-center">
            {#each marqueeItems as item (item)}
              <span
                class="px-5 text-sm font-medium tracking-wide whitespace-nowrap text-muted-foreground"
              >
                {item}
              </span>
              <span class="text-primary-ink/50">&#10022;</span>
            {/each}
          </div>
        {/each}
      </div>
    </div>
  </div>
</section>
