<script lang="ts">
  import { cn } from '$lib/utils';
  import { buttonVariants } from '$lib/components/ui/button';
  import type { DemoStep } from './steps';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CheckIcon from '@lucide/svelte/icons/check';
  import ClockIcon from '@lucide/svelte/icons/clock';
  import LockIcon from '@lucide/svelte/icons/lock';
  import RotateCcwIcon from '@lucide/svelte/icons/rotate-ccw';

  /**
   * One beat of the walkthrough, in one of four states: `done` collapses to a
   * line with a Revisit link, `current` is the only card with a button, `ready`
   * is open but not next, and `locked` says what unlocks it.
   */
  let {
    step,
    icon: Icon,
    n,
    state,
    href,
    cta,
    unlocks,
    connected = true
  }: {
    step: DemoStep;
    /** The step's own icon. Passed in because `steps.ts` imports no component. */
    icon: typeof CheckIcon;
    n: number;
    state: 'done' | 'current' | 'ready' | 'locked';
    /** Null exactly when `state` is `locked`. */
    href: string | null;
    cta: string;
    /** What the visitor has to do first. Read only in the `locked` state. */
    unlocks?: string;
    /** Whether another card follows, so the badge rule stops at the last one. */
    connected?: boolean;
  } = $props();
</script>

{#if state === 'done'}
  <a
    {href}
    class="group flex items-center gap-3.5 rounded-2xl border bg-card/60 px-4 py-3 transition-colors hover:border-primary-ink/30 hover:bg-card"
  >
    <span
      class="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"
    >
      <CheckIcon class="size-4" />
    </span>
    <div class="min-w-0 flex-1">
      <p class="truncate text-sm font-semibold">
        <span class="mr-1.5 font-display text-muted-foreground italic">{n}.</span>{step.title}
      </p>
    </div>
    <span
      class="flex shrink-0 items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors group-hover:text-foreground"
    >
      <RotateCcwIcon class="size-3.5" />
      <span class="hidden sm:inline">Revisit</span>
    </span>
  </a>
{:else if state === 'locked'}
  <div
    class="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl border border-dashed bg-card/40 px-4 py-3"
  >
    <!-- `basis-56`: on a phone the unlock line drops under the title. -->
    <p class="min-w-0 flex-1 basis-56 text-sm font-semibold text-muted-foreground">
      <span class="mr-1.5 font-display italic">{n}.</span>{step.title}
    </p>
    <span class="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <LockIcon class="size-3.5" />
      {unlocks}
    </span>
  </div>
{:else}
  <!-- The whole card is the link; named as the action and the step, not the whole copy. -->
  <a
    {href}
    aria-label="{cta}: {step.title}"
    class={cn(
      'group relative flex gap-4 overflow-hidden rounded-3xl border p-5 transition-colors sm:gap-6 sm:p-7',
      state === 'current'
        ? 'grain border-primary-ink/25 bg-card ring-2 ring-primary/40 hover:ring-primary/60'
        : 'border-dashed bg-card/40 hover:border-primary-ink/40 hover:bg-card'
    )}
  >
    <div class="relative flex shrink-0 flex-col items-center gap-3">
      <span
        class={cn(
          'flex size-11 items-center justify-center rounded-2xl sm:size-12',
          state === 'current'
            ? 'bg-primary text-primary-foreground'
            : 'bg-muted text-muted-foreground'
        )}
      >
        <Icon class="size-5" />
      </span>
      {#if connected}
        <span
          class={cn(
            'w-px flex-1 rounded-full',
            state === 'current' ? 'bg-primary/30' : 'bg-border'
          )}
          aria-hidden="true"
        ></span>
      {/if}
    </div>

    <div class="relative min-w-0 flex-1 pb-1">
      <h3 class="font-display text-xl font-semibold tracking-tight text-balance sm:text-2xl">
        <span class="mr-1.5 font-normal text-muted-foreground italic">{n}.</span>{step.title}
      </h3>
      <p class="mt-2 text-sm leading-relaxed text-pretty text-muted-foreground">{step.copy}</p>

      <div class="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3">
        {#if state === 'current'}
          <!-- A span, not a `<Button>`: a button nested in the card's link is invalid markup. -->
          <span class={buttonVariants({ variant: 'cta', size: 'cta' })}>
            {cta}
            <ArrowRightIcon />
          </span>
          <span class="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <ClockIcon class="size-3.5" />
            {step.takes}
          </span>
        {:else}
          <span class="inline-flex items-center gap-1.5 text-sm font-semibold text-primary-ink">
            {cta}
            <ArrowRightIcon class="size-3.5 transition-transform group-hover:translate-x-0.5" />
          </span>
          <span class="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <ClockIcon class="size-3.5" />
            {step.takes}
          </span>
        {/if}
      </div>
    </div>
  </a>
{/if}
