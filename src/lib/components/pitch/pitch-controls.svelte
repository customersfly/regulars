<script lang="ts">
  import { fade } from 'svelte/transition';
  import { Button } from '$lib/components/ui/button';
  import ChevronUpIcon from '@lucide/svelte/icons/chevron-up';
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';

  interface Props {
    current: number;
    labels: string[];
    goTo: (i: number) => void;
    hintVisible?: boolean;
  }

  let { current, labels, goTo, hintVisible = false }: Props = $props();
</script>

<!-- How far through the deck we are, as a hairline across the top. The dots say
     which slide; this says how much is left, which is the question an owner
     sitting through a pitch is actually asking. -->
<div class="fixed inset-x-0 top-0 z-10 h-0.5 bg-transparent print:hidden" aria-hidden="true">
  <div
    class="h-full bg-primary transition-[width] duration-500 ease-out"
    style="width: {((current + 1) / labels.length) * 100}%"
  ></div>
</div>

<!-- progress dots: right rail on desktop, bottom bar on mobile -->
<nav
  aria-label="Slides"
  class="fixed right-1/2 bottom-4 z-10 flex translate-x-1/2 items-center gap-2 rounded-full border bg-card/80 px-3 py-2 shadow-lg shadow-foreground/5 backdrop-blur-sm select-none sm:top-1/2 sm:right-4 sm:bottom-auto sm:translate-x-0 sm:-translate-y-1/2 sm:flex-col sm:px-2 sm:py-3 print:hidden"
>
  {#each labels as label, i (label)}
    <!-- The label is the key, which is why `deck.ts` labels must stay unique;
         `deck.spec.ts` fails the suite if two ever match. -->
    <button
      type="button"
      aria-label={label}
      aria-current={i === current ? 'true' : undefined}
      onclick={() => goTo(i)}
      class="group/dot relative rounded-full transition-all duration-300 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <span
        class={[
          'block rounded-full transition-all duration-300',
          i === current
            ? 'size-2.5 bg-primary-ink max-sm:w-6 sm:h-6'
            : 'size-2.5 bg-foreground/20 group-hover/dot:bg-foreground/45'
        ]}
      ></span>
      <!-- The slide's name, on hover or keyboard focus. Desktop only: on the
           bottom bar there is nowhere to put it that is not over a slide. -->
      <span
        class="pointer-events-none absolute top-1/2 right-full mr-3 hidden -translate-y-1/2 rounded-full border bg-card px-2.5 py-1 text-xs whitespace-nowrap opacity-0 shadow-md transition-opacity duration-200 group-hover/dot:opacity-100 group-focus-visible/dot:opacity-100 sm:block"
      >
        {label}
      </span>
    </button>
  {/each}
</nav>

<!-- slide counter -->
<p
  class="fixed bottom-5 left-5 z-10 font-mono text-xs text-muted-foreground tabular-nums select-none print:hidden"
  aria-hidden="true"
>
  {current + 1} / {labels.length}
</p>

<!-- prev / next. Not on a phone: the bottom bar of dots is already there, a
     swipe does the same job, and the stacked chevrons sat on top of the slide's
     last lines. -->
<div class="fixed right-4 bottom-4 z-10 hidden flex-row gap-1.5 sm:flex print:hidden">
  <Button
    variant="ghost"
    size="icon"
    aria-label="Previous slide"
    disabled={current === 0}
    onclick={() => goTo(current - 1)}
    class="rounded-full text-muted-foreground"
  >
    <ChevronUpIcon />
  </Button>
  <Button
    variant="ghost"
    size="icon"
    aria-label="Next slide"
    disabled={current === labels.length - 1}
    onclick={() => goTo(current + 1)}
    class="rounded-full text-muted-foreground"
  >
    <ChevronDownIcon />
  </Button>
</div>

<!-- one-time navigation hint -->
{#if hintVisible}
  <p
    transition:fade={{ duration: 300 }}
    class="pointer-events-none fixed bottom-16 left-1/2 z-10 -translate-x-1/2 text-sm text-muted-foreground/80 select-none sm:bottom-5 print:hidden"
  >
    <!-- Said for the device in hand: arrow keys mean nothing on a touch screen,
         and "swipe" means nothing to a presenter with a keyboard. -->
    <span class="[@media(pointer:coarse)]:hidden">
      Use <span class="font-mono">←</span> <span class="font-mono">→</span> to move
    </span>
    <span class="hidden [@media(pointer:coarse)]:inline">Swipe to move between slides</span>
  </p>
{/if}
