<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import { Badge } from '$lib/components/ui/badge';
  import Logo from '$lib/assets/logo.svelte';
  import type { SlideProps } from './slides';

  // /pitch?for=<slug> names a profile from prospects.ts; anything else — a name
  // typed on the spot, /pitch?for=Corner+Pizza — is shown exactly as it arrived.
  let { prospect = null, preparedFor = null }: SlideProps = $props();
  const badge = $derived(prospect?.name ?? preparedFor);

  // What the deck is about to walk through, running along the bottom edge.
  // Every item is a thing the product actually does; the deck says how, later.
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
</script>

<!-- ambient wash, the landing hero's -->
<div class="pointer-events-none absolute inset-0" aria-hidden="true">
  <div class="absolute -top-40 -right-40 size-144 rounded-full bg-primary/10 blur-3xl"></div>
  <div class="absolute -bottom-32 -left-48 size-112 rounded-full bg-accent/60 blur-3xl"></div>
  <div
    class="absolute inset-0 bg-[radial-gradient(var(--color-border)_1px,transparent_1px)] mask-[radial-gradient(ellipse_70%_60%_at_50%_40%,black,transparent)] bg-size-[30px_30px] opacity-50"
  ></div>
</div>

<div class="relative mx-auto flex w-full max-w-5xl flex-col items-start gap-7 px-6 py-14">
  <div class="flex w-full flex-wrap items-center justify-between gap-4">
    <a use:reveal class="flex items-center gap-2.5 text-xl font-semibold tracking-tight" href="/">
      <Logo class="size-9" />
      CustomersFly
    </a>
    {#if badge}
      <div use:reveal={60}>
        <Badge
          variant="secondary"
          class="h-auto rounded-full px-3.5 py-1.5 text-[0.8rem] font-medium whitespace-normal"
        >
          Prepared for {badge}
        </Badge>
      </div>
    {/if}
  </div>

  <h1
    use:reveal={120}
    class="font-display text-[clamp(2.9rem,9vw,6.5rem)] leading-[0.96] font-semibold tracking-tight text-balance"
  >
    Get
    <span class="relative inline-block whitespace-nowrap">
      <em class="text-primary-ink italic">new guests</em>
      <!-- Drawn on once, the way a pen would. `--draw-length` and the dash
           array are the same number: the path's own length. -->
      <svg
        class="absolute -bottom-1 left-0 w-full sm:-bottom-2.5"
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
    through the door — and back again.
  </h1>

  <p
    use:reveal={220}
    class="max-w-2xl text-lg leading-relaxed text-pretty text-muted-foreground sm:text-xl"
  >
    The done-for-you system for independent restaurants — an exclusive offer wherever new people
    already stand, a gift that brings them back, and the Google reviews that win your block. We run
    all of it, and show you every signup and every click it produced.
  </p>
</div>

<!-- The deck's contents, running near the bottom edge. Held off the edge
     itself: `pitch-controls` parks the slide counter, the hint and the
     prev/next buttons down there, and a full-width band under them is a band
     with writing on top of it. -->
<div
  class="absolute inset-x-0 bottom-28 border-y bg-card/70 py-3.5 sm:bottom-16"
  aria-hidden="true"
>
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
