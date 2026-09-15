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
   * One beat of the walkthrough, in one of four states.
   *
   * The four do not look like one another on purpose: a list of identical cards
   * cannot answer "what do I do next?". Only the two open states get a full
   * card; the other two are lines, so the eye lands on what can be done now.
   *
   * - `done` collapses to a line. It has been read; it only has to stay
   *   reachable, so it keeps a Revisit link and gives up its copy.
   * - `current` is the only card with a button and a ring.
   * - `ready` is open but is not the next thing — a full card with its copy,
   *   reachable, no button. The walkthrough really does open two doors at once
   *   after signup (the message and the link inside it), and drawing the second
   *   one shut would be a claim the visitor can disprove by clicking it.
   * - `locked` collapses to a line too — its copy describes a screen the
   *   visitor cannot open yet — and says what unlocks it rather than just
   *   going grey.
   *
   * The step number is a Fraunces numeral before the title in every state. The
   * act header above the list already says whose screen it is, so the card
   * does not say it again.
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
{:else if state === 'locked'}
  <!-- Not a link: `href` is null here, and there is nowhere to go yet. -->
  <div
    class="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl border border-dashed bg-card/40 px-4 py-3"
  >
    <!-- `basis-56`: on a phone the unlock line drops under the title instead
         of squeezing it into a column three words wide. -->
    <p class="min-w-0 flex-1 basis-56 text-sm font-semibold text-muted-foreground">
      <span class="mr-1.5 font-display italic">{n}.</span>{step.title}
    </p>
    <span class="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <LockIcon class="size-3.5" />
      {unlocks}
    </span>
  </div>
{:else}
  <!-- The whole card is the link, so its accessible name would otherwise be
       the title, the copy and the button run together. Named as the action
       and the step instead, which is what a reader tabbing through wants. -->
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
      <h3 class="font-display text-xl font-semibold tracking-tight text-balance sm:text-2xl">
        <span class="mr-1.5 font-normal text-muted-foreground italic">{n}.</span>{step.title}
      </h3>
      <p class="mt-2 text-sm leading-relaxed text-pretty text-muted-foreground">{step.copy}</p>

      <div class="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3">
        {#if state === 'current'}
          <!-- The CTA's look on a span rather than a `<Button>`: the whole card
               is already the link, and a link or button nested inside it is
               invalid markup with two tab stops for one destination. -->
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
