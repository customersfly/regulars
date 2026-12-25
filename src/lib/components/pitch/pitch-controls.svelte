<script lang="ts">
  import { fade } from 'svelte/transition';
  import { Button } from '#lib/components/ui/button/index.js';
  import ChevronUpIcon from '@lucide/svelte/icons/chevron-up';
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';

  let {
    current,
    labels,
    goTo,
    hintVisible = false,
    onCharcoal = false,
  }: {
    current: number;
    labels: string[];
    goTo: (i: number) => void;
    hintVisible?: boolean;
    /** The current slide is charcoal, so the bare controls take the light half of the pair. */
    onCharcoal?: boolean;
  } = $props();

  const quiet = $derived(
    onCharcoal ? 'text-card/70 hover:bg-card/10 hover:text-card' : 'text-muted-foreground',
  );
</script>

<!-- One progress system: the lamp along the top edge says how much is left, the dots say which
     slide, and each slide's eyebrow numeral says where it sits. -->
<div class="fixed inset-x-0 top-0 z-10 h-1 print:hidden" aria-hidden="true">
  <div
    class="h-full bg-primary transition-[width] duration-500 ease-out motion-reduce:transition-none"
    style:width="{((current + 1) / labels.length) * 100}%"
  ></div>
</div>

<!-- A bare rail on the right from `sm`; a card bar along the bottom on a phone, where there is
     nothing behind the dots to read them against. Each dot is a 24px target. -->
<nav
  aria-label="Slides"
  class={[
    'fixed right-1/2 bottom-4 z-10 flex translate-x-1/2 items-center rounded-full bg-card px-2 py-1 shadow-hard select-none sm:top-1/2 sm:right-6 sm:bottom-auto sm:translate-x-0 sm:-translate-y-1/2 sm:flex-col sm:shadow-none print:hidden',
    // On a charcoal slide the rail crosses the amber disc, so it gets a charcoal pill, and the
    // lamp as its focus ring (the amber ink is 2.9:1 there).
    onCharcoal
      ? 'sm:bg-foreground sm:px-1 sm:py-1.5 sm:[--ring:var(--primary)]'
      : 'sm:bg-transparent sm:p-0',
  ]}
>
  {#each labels as label, i (label)}
    <button
      type="button"
      aria-label={label}
      aria-current={i === current ? 'true' : undefined}
      onclick={() => goTo(i)}
      class="group/dot relative flex size-6 items-center justify-center rounded-full"
    >
      <span
        class={[
          'block rounded-full transition-all duration-300 motion-reduce:transition-none',
          i === current
            ? 'bg-primary max-sm:h-2 max-sm:w-6 sm:h-6 sm:w-2'
            : onCharcoal
              ? 'size-1.5 bg-border sm:bg-card/70 sm:group-hover/dot:bg-card'
              : 'size-1.5 bg-border group-hover/dot:bg-muted-foreground',
        ]}
      ></span>
      <!-- The slide's name on hover or focus. Not on the phone's bottom bar, where it would
           cover the slide. -->
      <span
        class="pointer-events-none absolute top-1/2 right-full mr-2 hidden -translate-y-1/2 rounded-xl bg-card px-2.5 py-1 text-xs whitespace-nowrap text-foreground opacity-0 shadow-hard transition-opacity duration-200 group-hover/dot:opacity-100 group-focus-visible/dot:opacity-100 sm:block"
      >
        {label}
      </span>
    </button>
  {/each}
</nav>

<!-- Previous and next. Not on a phone: the dots and a swipe already do the job. -->
<div
  class={[
    'fixed right-4 bottom-4 z-10 hidden flex-row gap-1.5 sm:flex print:hidden',
    onCharcoal && '[--ring:var(--primary)]',
  ]}
>
  <Button
    variant="ghost"
    size="icon"
    aria-label="Previous slide"
    disabled={current === 0}
    onclick={() => goTo(current - 1)}
    class={['rounded-xl', quiet]}
  >
    <ChevronUpIcon />
  </Button>
  <Button
    variant="ghost"
    size="icon"
    aria-label="Next slide"
    disabled={current === labels.length - 1}
    onclick={() => goTo(current + 1)}
    class={['rounded-xl', quiet]}
  >
    <ChevronDownIcon />
  </Button>
</div>

<!-- Shown until the first move, which is almost always on the charcoal opener, so it is a
     charcoal chip: part of that slide, and still legible on a light one reached by a link. -->
{#if hintVisible}
  <p
    transition:fade={{ duration: 300 }}
    class="pointer-events-none fixed bottom-16 left-1/2 z-10 -translate-x-1/2 rounded-full bg-foreground px-3 py-1 text-center text-sm whitespace-nowrap text-card/80 select-none sm:bottom-5 print:hidden"
  >
    <span class="[@media(pointer:coarse)]:hidden">Use the arrow keys</span>
    <span class="hidden [@media(pointer:coarse)]:inline">Swipe to move between slides</span>
  </p>
{/if}
