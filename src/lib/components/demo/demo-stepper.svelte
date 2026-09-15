<script lang="ts">
  import { cn } from '$lib/utils';
  import { DEMO_STEPS, type DemoStepNumber } from './steps';
  import TicketIcon from '@lucide/svelte/icons/ticket';
  import CheckIcon from '@lucide/svelte/icons/check';

  // The walkthrough's "you are here". `paper` is the guest pages' look: those
  // routes are bare, so the bar sits at the top; app pages sit under the fixed
  // header (`top-17`).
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
  // Filled to the middle of the current dot: the step is begun, not finished.
  let progress = $derived(((step - 0.5) / DEMO_STEPS.length) * 100);
</script>

<div
  class={cn(
    'sticky z-30 backdrop-blur',
    tone === 'paper'
      ? 'top-0 bg-card/75 supports-[backdrop-filter]:bg-card/65'
      : 'top-17 border-b bg-background/85'
  )}
>
  <div class="mx-auto flex w-full max-w-4xl items-center gap-3 px-4 py-2.5 sm:gap-6">
    <a
      href="/demo"
      class="flex shrink-0 items-center gap-1.5 text-sm font-semibold text-primary-ink transition-opacity hover:opacity-75"
    >
      <TicketIcon class="size-4" />
      <span class="hidden sm:inline">Live demo</span>
      <span class="sm:hidden">Demo</span>
    </a>

    <p class="flex-1 text-right text-xs text-muted-foreground sm:hidden">
      Step {step} of {DEMO_STEPS.length} &middot;
      <span class="font-semibold text-foreground">{current.label}</span>
    </p>

    <ol class="hidden flex-1 items-center sm:flex">
      {#each DEMO_STEPS as { label }, i (label)}
        {@const n = i + 1}
        <li class={cn('flex items-center gap-1.5', i > 0 && 'flex-1')}>
          {#if i > 0}
            <span
              class={cn('h-px min-w-2 flex-1', n <= step ? 'bg-primary/60' : 'bg-border')}
              aria-hidden="true"
            ></span>
          {/if}
          <span
            class={cn(
              'flex items-center gap-1.5 rounded-full py-0.5 pr-2.5 pl-0.5 text-xs whitespace-nowrap transition-colors',
              n === step
                ? 'bg-primary font-semibold text-primary-foreground'
                : n < step
                  ? 'font-medium text-foreground'
                  : 'text-muted-foreground'
            )}
            aria-current={n === step ? 'step' : undefined}
          >
            <span
              class={cn(
                'flex size-5 items-center justify-center rounded-full text-[0.65rem] font-semibold',
                n === step
                  ? 'bg-primary-foreground/20'
                  : n <= done
                    ? 'bg-primary/20 text-primary-ink'
                    : 'bg-muted'
              )}
              aria-hidden="true"
            >
              {#if n <= done}
                <CheckIcon class="size-3" />
              {:else}
                {n}
              {/if}
            </span>
            {label}
          </span>
        </li>
      {/each}
    </ol>
  </div>

  <div class="h-0.5 bg-border/70" aria-hidden="true">
    <div
      class="h-full bg-primary transition-[width] duration-700 ease-out"
      style="width: {progress}%"
    ></div>
  </div>
</div>
