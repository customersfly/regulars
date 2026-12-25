<script lang="ts">
  import StatTile from '#lib/components/stat-tile.svelte';

  // The owner dashboard's own tiles with a made-up restaurant's figures. Signups is the one
  // lit tile: it is the number the section is about. Nothing here is a kind of number the
  // real dashboard does not carry, and none of it is money. Fixed series, so the server and
  // the hydrated page draw the same thing.
  const tiles = [
    {
      label: 'VIP signups',
      value: '386',
      frame: 'all time',
      sub: '31 in the last 30 days',
      spark: [4, 2, 5, 3, 6, 4, 7, 5, 8, 6, 9, 7, 6, 9, 8, 11, 9, 12, 10, 13],
      form: 'bar' as const,
      color: 'var(--chart-1)',
      lit: true,
    },
    {
      label: 'Welcome offer clicks',
      value: '141',
      frame: 'all time',
      sub: 'Each guest counted once',
      spark: [2, 3, 3, 4, 3, 5, 4, 6, 5, 7],
      form: 'bar' as const,
      color: 'var(--chart-2)',
      lit: false,
    },
    {
      label: 'In-store redemptions',
      value: '52',
      frame: 'all time',
      sub: 'Gifts shown to staff',
      spark: [1, 2, 2, 3, 2, 3, 4, 3, 4, 5],
      form: 'bar' as const,
      color: 'var(--chart-3)',
      lit: false,
    },
    {
      label: 'Google reviews',
      value: '212',
      frame: 'on Google',
      sub: 'Up from 203 at the first reading',
      spark: [203, 203, 204, 205, 206, 207, 209, 210, 211, 212],
      form: 'line' as const,
      color: 'var(--chart-4)',
      lit: false,
    },
  ];
</script>

<section id="results" class="px-4 py-16 sm:px-6 sm:py-20 lg:px-10">
  <div
    class="mx-auto grid w-full max-w-7xl items-start gap-10 lg:grid-cols-[22.5rem_minmax(0,1fr)] lg:gap-12"
  >
    <div class="flex flex-col gap-5">
      <h2 class="font-display text-[clamp(2.5rem,6vw,4.5rem)] leading-[0.88] text-balance">
        What the owner sees.
      </h2>
      <p class="text-lede leading-relaxed text-pretty text-muted-foreground">
        Every figure on the dashboard is something that happened: a signup, a tap on a link, a gift
        shown to staff, a review that appeared. Each guest is counted once.
      </p>
      <p class="rounded-xl bg-card p-4 text-small leading-relaxed font-medium shadow-hard">
        The order happens on the restaurant’s own site or till. This software never sees it, so
        there is no revenue figure here and no guessing at one.
      </p>
    </div>

    <div class="flex flex-col gap-3">
      <div class="grid gap-4 sm:grid-cols-2">
        {#each tiles as { label, value, frame, sub, spark, form, color, lit } (label)}
          <StatTile {label} {value} {frame} {sub} {spark} sparkForm={form} {color} {lit} />
        {/each}
      </div>
      <p class="text-sm text-muted-foreground">Sample figures from a made-up restaurant.</p>
    </div>
  </div>
</section>
