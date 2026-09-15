<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import { Badge } from '$lib/components/ui/badge';
  import Logo from '$lib/assets/logo.svelte';
  import type { SlideProps } from './slides';

  // /pitch?for=<slug> names a profile from prospects.ts; anything else — a name
  // typed on the spot, /pitch?for=Corner+Pizza — is shown exactly as it arrived.
  let { prospect = null, preparedFor = null }: SlideProps = $props();
  const badge = $derived(prospect?.name ?? preparedFor);
</script>

<div class="mx-auto flex w-full max-w-5xl flex-col items-start gap-7 px-6 py-14">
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
    <!-- A non-breaking space before the dash, so a wrap never starts a line
         with "— and". -->
    through the door&nbsp;— and back again.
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
