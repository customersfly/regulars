<script lang="ts">
  import { cn } from '#lib/utils.js';
  import { DEMO_STEPS, type DemoStepNumber } from './steps';
  import CheckIcon from '@lucide/svelte/icons/check';

  // The walkthrough's "you are here": one disc per beat, the current one lit,
  // the finished ones charcoal with a check. `paper` is the guest pages' look:
  // those routes are bare, so the bar sits at the top; app pages sit under the
  // fixed header (`top-17`).
  let {
    step,
    tone = 'app',
    done = 0
  }: {
    step: DemoStepNumber;
    tone?: 'app' | 'paper';
    /**
     * How many steps the visitor has actually finished, not `step - 1`: the
     * hub offers "read the messages first" to someone who has signed up for
     * nothing. Each page passes what its own load can prove.
     */
    done?: number;
  } = $props();

  let current = $derived(DEMO_STEPS[step - 1]);
</script>

<div
  class={cn(
    'sticky z-30 border-b-2 border-border',
    tone === 'paper' ? 'top-0 bg-card' : 'top-17 bg-background'
  )}
>
  <div class="mx-auto flex w-full max-w-6xl items-center gap-3 px-4 py-2.5 sm:gap-6 sm:px-6">
    <a
      href="/demo"
      class="shrink-0 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
    >
      <span class="max-sm:hidden">The demo</span>
      <span class="sm:hidden">Demo</span>
    </a>

    <ol class="flex flex-1 items-center justify-center">
      {#each DEMO_STEPS as { label }, i (label)}
        {@const n = i + 1}
        <li class="flex items-center">
          {#if i > 0}
            <span class="h-0.5 w-4 bg-border sm:w-8" aria-hidden="true"></span>
          {/if}
          <span
            class={cn(
              'flex size-8 items-center justify-center rounded-full font-display text-[0.8rem]',
              n === step
                ? 'bg-primary text-primary-foreground'
                : n <= done
                  ? 'bg-foreground text-background'
                  : 'bg-card text-muted-foreground shadow-hard'
            )}
            aria-current={n === step ? 'step' : undefined}
          >
            {#if n <= done && n !== step}
              <CheckIcon class="size-4" />
            {:else}
              {n}
            {/if}
            <span class="sr-only">{label}</span>
          </span>
        </li>
      {/each}
    </ol>

    <!-- Under 360px the numbered punches already say where the reader is. -->
    <p class="shrink-0 text-right text-xs text-muted-foreground max-[359px]:sr-only sm:text-sm">
      Step {step} of {DEMO_STEPS.length}<span class="max-sm:hidden">
        &nbsp;&middot; <span class="font-medium text-foreground">{current.label}</span>
      </span>
    </p>
  </div>
</div>
