<script lang="ts">
  import StatTile from '$lib/components/dashboard/stat-tile.svelte';

  // The owner dashboard's own tiles, with a sample restaurant's figures. The
  // signups tile is the screen's one lit thing: it is the number the section is
  // about. Nothing here is a kind of number the real page does not carry, and
  // none of it is money.
  //
  // Fixed series, so the drawing is the same on the server as after hydration.
  const tiles = [
    {
      label: 'VIP signups, all time',
      value: '386',
      sub: '+31 in the last 30 days',
      spark: [4, 2, 5, 3, 6, 4, 7, 5, 8, 6, 9, 7, 6, 9, 8, 11, 9, 12, 10, 13],
      form: 'bar' as const,
      color: 'var(--chart-1)',
      lit: true
    },
    {
      label: 'Welcome offer clicks',
      value: '141',
      sub: 'each guest counted once',
      spark: [2, 3, 3, 4, 3, 5, 4, 6, 5, 7],
      form: 'bar' as const,
      color: 'var(--chart-2)',
      lit: false
    },
    {
      label: 'In-store redemptions',
      value: '52',
      sub: 'shown to staff, timed',
      spark: [1, 2, 2, 3, 2, 3, 4, 3, 4, 5],
      form: 'bar' as const,
      color: 'var(--chart-3)',
      lit: false
    },
    {
      label: 'Google reviews',
      value: '212',
      sub: 'up from 203 since the first card',
      spark: [203, 203, 204, 205, 206, 207, 209, 210, 211, 212],
      form: 'line' as const,
      color: 'var(--chart-4)',
      lit: false
    }
  ];
</script>

<section id="results" class="scroll-mt-24 px-4 py-16 sm:px-6 sm:py-20 lg:px-10">
  <div
    class="mx-auto grid w-full max-w-7xl items-start gap-10 lg:grid-cols-[22.5rem_minmax(0,1fr)] lg:gap-12"
  >
    <div class="flex flex-col gap-5">
      <h2 class="font-display text-[clamp(2.5rem,6vw,4.5rem)] leading-[0.88] text-balance">
        What you can see.
      </h2>
      <p class="text-[1.0625rem] leading-relaxed text-pretty text-muted-foreground">
        Everything on your dashboard is something that happened. A signup, a tap on a link, a gift
        shown to staff, a review that appeared. Each guest is counted once.
      </p>
      <p class="rounded-xl bg-card p-4 text-[0.9375rem] leading-relaxed font-medium shadow-hard">
        The order happens on your site. We never see it, so there is no revenue figure here and
        never will be.
      </p>
    </div>

    <div class="flex flex-col gap-3">
      <div class="grid gap-4 sm:grid-cols-2">
        {#each tiles as { label, value, sub, spark, form, color, lit } (label)}
          <StatTile {label} {value} {sub} {spark} sparkForm={form} {color} {lit} />
        {/each}
      </div>
      <p class="text-sm text-muted-foreground">
        Figures from a sample restaurant, not a client's.
      </p>
    </div>
  </div>
</section>
