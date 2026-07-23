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

<!-- progress dots: right rail on desktop, bottom bar on mobile -->
<nav
  aria-label="Slides"
  class="fixed right-1/2 bottom-4 z-10 flex translate-x-1/2 items-center gap-2 rounded-full border bg-card/80 px-3 py-2 shadow-lg shadow-foreground/5 backdrop-blur-sm select-none print:hidden sm:top-1/2 sm:right-4 sm:bottom-auto sm:translate-x-0 sm:-translate-y-1/2 sm:flex-col sm:px-2 sm:py-3"
>
  {#each labels as label, i (label)}
    <button
      type="button"
      aria-label={label}
      aria-current={i === current ? 'true' : undefined}
      onclick={() => goTo(i)}
      class={[
        'rounded-full transition-all duration-300',
        i === current
          ? 'size-2.5 bg-primary-ink max-sm:w-6 sm:h-6'
          : 'size-2.5 bg-foreground/20 hover:bg-foreground/40'
      ]}
    ></button>
  {/each}
</nav>

<!-- slide counter -->
<p
  class="fixed bottom-5 left-5 z-10 font-mono text-xs text-muted-foreground tabular-nums select-none print:hidden"
  aria-hidden="true"
>
  {current + 1} / {labels.length}
</p>

<!-- prev / next -->
<div class="fixed right-4 bottom-14 z-10 flex flex-col gap-1.5 print:hidden sm:bottom-4 sm:flex-row">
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
    class="pointer-events-none fixed bottom-16 left-1/2 z-10 -translate-x-1/2 text-sm text-muted-foreground/80 select-none print:hidden sm:bottom-5"
  >
    Use <span class="font-mono">←</span> <span class="font-mono">→</span> or swipe
  </p>
{/if}
