<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import { Badge } from '$lib/components/ui/badge';
  import Logo from '$lib/assets/logo.svelte';
  import type { SlideProps } from './slides';

  // /pitch?for=lisas names a prospect; /pitch?for=Trattoria+Sole is shown as typed.
  let { prospect = null, preparedFor = null }: SlideProps = $props();
  const badge = $derived(prospect?.name ?? preparedFor);
</script>

<!-- warm ambient background, borrowed from the landing hero -->
<div class="pointer-events-none absolute inset-0" aria-hidden="true">
  <div class="absolute -top-32 -right-40 size-144 rounded-full bg-primary/10 blur-3xl"></div>
  <div
    class="absolute bottom-1/4 -left-48 size-112 rounded-full bg-accent/60 blur-3xl dark:bg-accent/25"
  ></div>
  <div
    class="absolute inset-0 bg-[radial-gradient(var(--color-border)_1px,transparent_1px)] mask-[radial-gradient(ellipse_70%_60%_at_50%_40%,black,transparent)] bg-size-[28px_28px] opacity-[0.5]"
  ></div>
</div>

<div class="relative mx-auto flex w-full max-w-4xl flex-col items-center gap-7 px-6 py-16 text-center">
  <a
    use:reveal
    class="flex items-center gap-2.5 text-xl font-semibold tracking-tight"
    href="/"
  >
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

  <h1
    use:reveal={120}
    class="font-display text-[clamp(2.75rem,8vw,5.5rem)] leading-[1.02] font-semibold tracking-tight text-balance"
  >
    Get <em class="text-primary-ink italic">new guests</em> through the door — and back again.
  </h1>

  <p use:reveal={200} class="max-w-2xl text-lg leading-relaxed text-pretty text-muted-foreground">
    The done-for-you system for independent restaurants — an exclusive offer wherever new people
    already stand, a gift that brings them back, and the Google reviews that win your block. We
    run it and show you every guest it produced.
  </p>
</div>
