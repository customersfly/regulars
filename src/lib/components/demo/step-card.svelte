<script lang="ts">
  import { cn } from '$lib/utils';
  import type { DemoStep } from './steps';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CheckIcon from '@lucide/svelte/icons/check';
  import ClockIcon from '@lucide/svelte/icons/clock';
  import LockIcon from '@lucide/svelte/icons/lock';
  import RotateCcwIcon from '@lucide/svelte/icons/rotate-ccw';

  /**
   * One beat of the walkthrough, in one of three states.
   *
   * The three do not look like one another on purpose. A list where every row
   * is an identical card is a list that cannot answer "what do I do next?", and
   * that was the old hub's whole problem: four equal cards, one of them dimmed
   * with no word about why.
   *
   * - `done` collapses to a line. It has been read; it only has to stay
   *   reachable, so it keeps a link and gives up its copy.
   * - `current` is the only card with a button, a ring and a wash.
   * - `ready` is open but is not the next thing — reachable, quiet, no button.
   *   The walkthrough really does open two doors at once after signup (the
   *   message and the link inside it), and dimming the second one shut would
   *   be a lie the visitor can disprove by clicking it.
   * - `locked` says what unlocks it rather than just going grey.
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
    /** Null exactly when `state` is `locked` — there is nowhere to go yet. */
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
{:else}
  <svelte:element
    this={href ? 'a' : 'div'}
    href={href ?? undefined}
    class={cn(
      'group relative flex gap-4 overflow-hidden rounded-3xl border p-5 transition-all sm:gap-6 sm:p-7',
      state === 'current'
        ? 'grain border-primary-ink/25 bg-card shadow-xl shadow-primary/10 ring-2 ring-primary/40 hover:-translate-y-0.5 hover:shadow-2xl hover:shadow-primary/15'
        : state === 'ready'
          ? 'border-dashed bg-card/40 hover:border-primary-ink/40 hover:bg-card'
          : 'border-dashed bg-card/40'
    )}
  >
    {#if state === 'current'}
      <!-- The wash is what makes "next" readable at a glance from the top of
           the page, before a word has been read. -->
      <div
        class="pointer-events-none absolute -top-16 -right-10 size-56 rounded-full bg-primary/15 blur-3xl"
        aria-hidden="true"
      ></div>
    {/if}

    <div class="relative flex shrink-0 flex-col items-center gap-3">
      <span
        class={cn(
          'flex size-11 items-center justify-center rounded-2xl sm:size-12',
          state === 'current'
            ? 'bg-primary text-primary-foreground shadow-sm shadow-primary/40'
            : 'bg-muted text-muted-foreground'
        )}
      >
        {#if state === 'locked'}
          <LockIcon class="size-5" />
        {:else}
          <Icon class="size-5" />
        {/if}
      </span>
      <!-- The rule under the badge is what ties the card to the one below it,
           so the four read as a route rather than as four offers. -->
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
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <p
          class={cn(
            'text-[0.7rem] font-semibold tracking-[0.16em] uppercase',
            state === 'current' ? 'text-primary-ink' : 'text-muted-foreground'
          )}
        >
          {n}. {step.role}
        </p>
        {#if state === 'current'}
          <span
            class="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-2.5 py-0.5 text-[0.7rem] font-semibold text-primary-ink"
          >
            <span class="relative flex size-1.5" aria-hidden="true">
              <span
                class="absolute inline-flex size-full animate-ping rounded-full bg-primary-ink opacity-60"
              ></span>
              <span class="relative inline-flex size-1.5 rounded-full bg-primary-ink"></span>
            </span>
            You are here
          </span>
        {/if}
      </div>

      <h3
        class={cn(
          'mt-1.5 font-display text-xl font-semibold tracking-tight text-balance sm:text-2xl',
          state === 'locked' && 'text-muted-foreground'
        )}
      >
        {step.title}
      </h3>
      <p class="mt-2 text-sm leading-relaxed text-pretty text-muted-foreground">{step.copy}</p>

      <div class="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3">
        {#if state === 'current'}
          <span
            class="inline-flex h-11 items-center gap-2.5 rounded-full bg-primary pr-2 pl-5 text-sm font-semibold text-primary-foreground shadow-lg shadow-primary/25"
          >
            {cta}
            <span
              class="flex size-7 items-center justify-center rounded-full bg-primary-foreground/15 transition-transform duration-300 group-hover:translate-x-0.5"
            >
              <ArrowRightIcon class="size-3.5" />
            </span>
          </span>
          <span class="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <ClockIcon class="size-3.5" />
            {step.takes}
          </span>
        {:else if state === 'ready'}
          <span class="inline-flex items-center gap-1.5 text-sm font-semibold text-primary-ink">
            {cta}
            <ArrowRightIcon
              class="size-3.5 transition-transform group-hover:translate-x-0.5"
            />
          </span>
          <span class="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <ClockIcon class="size-3.5" />
            {step.takes}
          </span>
        {:else}
          <span class="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <LockIcon class="size-3.5" />
            {unlocks}
          </span>
        {/if}
      </div>
    </div>
  </svelte:element>
{/if}
