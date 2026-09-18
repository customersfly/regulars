<script lang="ts">
  import { cn } from '$lib/utils';
  import { buttonVariants } from '$lib/components/ui/button';
  import type { DemoStep } from './steps';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CheckIcon from '@lucide/svelte/icons/check';
  import LockIcon from '@lucide/svelte/icons/lock';
  import RotateCcwIcon from '@lucide/svelte/icons/rotate-ccw';

  /**
   * One beat of the walkthrough as a tile, in one of four states: `current` is
   * the lit one and the only card with a button, `done` wears a check and a
   * Revisit link, `ready` is open but not next, and `locked` is dimmed and says
   * what unlocks it.
   */
  let {
    step,
    icon: Icon,
    n,
    state,
    href,
    cta,
    unlocks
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
  } = $props();

  let tile = 'flex flex-col gap-3 rounded-3xl p-5 sm:p-6';
  let title = 'text-xl font-bold tracking-tight text-balance sm:text-[1.375rem] sm:leading-[1.05]';
</script>

{#if state === 'locked'}
  <div class={cn(tile, 'bg-card opacity-60 shadow-hard')}>
    <div class="flex items-start justify-between gap-2">
      <span class="font-display text-[1.75rem]">{n}</span>
      <LockIcon class="mt-1 size-5 text-muted-foreground" aria-label="Locked" />
    </div>
    <h3 class={cn(title, 'text-muted-foreground')}>{step.title}</h3>
    <p class="text-[13px] text-muted-foreground">{step.takes}</p>
    <p class="mt-auto pt-2 text-[13px] leading-relaxed text-pretty text-muted-foreground">
      {unlocks}
    </p>
  </div>
{:else if state === 'done'}
  <a {href} class={cn(tile, 'group bg-card shadow-hard')} aria-label="Revisit: {step.title}">
    <div class="flex items-start justify-between gap-2">
      <span class="font-display text-[1.75rem]">{n}</span>
      <span
        class="mt-0.5 flex size-7 items-center justify-center rounded-full bg-foreground text-background"
      >
        <CheckIcon class="size-4" />
        <span class="sr-only">Done</span>
      </span>
    </div>
    <h3 class={title}>{step.title}</h3>
    <p class="text-[13px] text-muted-foreground">{step.takes}</p>
    <p
      class="mt-auto inline-flex items-center gap-1.5 pt-2 text-sm font-bold text-primary-ink group-hover:underline"
    >
      <RotateCcwIcon class="size-3.5" />
      Revisit
    </p>
  </a>
{:else}
  <!-- The whole card is the link; named as the action and the step, not the whole copy. -->
  <a
    {href}
    aria-label="{cta}: {step.title}"
    class={cn(
      tile,
      'group',
      state === 'current' ? 'bg-primary text-primary-foreground' : 'bg-card shadow-hard'
    )}
  >
    <div class="flex items-start justify-between gap-2">
      <span class="font-display text-[1.75rem]">{n}</span>
      <Icon
        class={cn(
          'mt-1 size-5',
          state === 'current' ? 'text-primary-foreground' : 'text-muted-foreground'
        )}
        aria-hidden="true"
      />
    </div>
    <h3 class={title}>{step.title}</h3>
    <p class={cn('text-[13px]', state === 'current' ? '' : 'text-muted-foreground')}>
      {step.takes}
    </p>
    <p
      class={cn(
        'text-[13px] leading-relaxed text-pretty',
        state === 'current' ? '' : 'text-muted-foreground'
      )}
    >
      {step.copy}
    </p>

    <div class="mt-auto pt-2">
      {#if state === 'current'}
        <!-- A span, not a `<Button>`: a button nested in the card's link is invalid markup.
             The tile under it is the lamp in either mode, so the control is pinned to the
             pair that does not flip: charcoal, lettered in amber. -->
        <span
          class={cn(
            buttonVariants({ variant: 'cta-inverse', size: 'cta-sm' }),
            'bg-primary-foreground text-primary hover:bg-primary-foreground/90 dark:text-primary'
          )}
        >
          {cta}
          <ArrowRightIcon />
        </span>
      {:else}
        <span class="inline-flex items-center gap-1.5 text-sm font-bold text-primary-ink">
          {cta}
          <ArrowRightIcon class="size-3.5 transition-transform group-hover:translate-x-0.5" />
        </span>
      {/if}
    </div>
  </a>
{/if}
