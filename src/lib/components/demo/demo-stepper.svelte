<script lang="ts">
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CheckIcon from '@lucide/svelte/icons/check';
  import { DEMO_STEPS, stepHref, stepNumber, type StepKey } from './steps.js';

  /**
   * The walkthrough's "you are here": a disc per step, the current one lit, the finished ones
   * charcoal with a check, each a plain link where it has somewhere to go. `paper` is the guest
   * pages' look, at the top of a bare page; `site` sits under the fixed header.
   */
  let {
    current,
    done = 0,
    token = null,
    next = false,
    tone = 'site',
  }: {
    current: StepKey;
    /** Steps the visitor has finished, as the page can prove it. */
    done?: number;
    /** The visitor's offer token, which the gift step's link needs. */
    token?: string | null;
    /** Offer the following step at the bar's end. */
    next?: boolean;
    tone?: 'site' | 'paper';
  } = $props();

  let at = $derived(stepNumber(current));
  let following = $derived(next ? DEMO_STEPS[at] : undefined);
  let nextHref = $derived(following ? stepHref(following.key, token) : null);
</script>

<div
  class={[
    'sticky z-30 border-b-2 border-border',
    tone === 'paper' ? 'top-0 bg-card' : 'top-17 bg-background',
  ]}
>
  <div class="mx-auto flex w-full max-w-6xl items-center gap-3 px-4 py-2.5 sm:gap-6 sm:px-6">
    <a
      href="/demo"
      class="inline-flex min-h-11 shrink-0 items-center text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
    >
      The demo
    </a>

    <ol class="flex flex-1 items-center justify-center" aria-label="Demo steps">
      {#each DEMO_STEPS as step, i (step.key)}
        {const n = $derived(i + 1)}
        {const href = $derived(stepHref(step.key, token))}
        <li class="flex items-center">
          {#if i > 0}
            <span class="h-0.5 w-2.5 bg-border sm:w-8" aria-hidden="true"></span>
          {/if}
          <svelte:element
            this={href && n !== at ? 'a' : 'span'}
            href={href && n !== at ? href : undefined}
            aria-current={n === at ? 'step' : undefined}
            data-sveltekit-preload-data={step.key === 'gift' ? false : undefined}
            class={[
              'flex size-8 items-center justify-center rounded-full font-display text-sm',
              n === at
                ? 'bg-primary text-primary-foreground'
                : n <= done
                  ? 'bg-foreground text-background'
                  : 'bg-muted text-muted-foreground',
            ]}
          >
            {#if n <= done && n !== at}
              <CheckIcon class="size-4" aria-hidden="true" />
            {:else}
              <span aria-hidden="true">{n}</span>
            {/if}
            <span class="sr-only">
              Step {n}: {step.label}{n <= done && n !== at ? ', done' : ''}
            </span>
          </svelte:element>
        </li>
      {/each}
    </ol>

    {#if following && nextHref}
      <a
        href={nextHref}
        class="inline-flex min-h-11 shrink-0 items-center gap-1.5 text-sm font-bold underline decoration-2 underline-offset-4 hover:decoration-primary"
        data-sveltekit-preload-data={following.key === 'gift' ? false : undefined}
      >
        <!-- One span, so the flex gap falls only before the arrow, never before the colon. -->
        <span>Next<span class="max-sm:sr-only">: {following.label}</span></span>
        <ArrowRightIcon class="size-4" aria-hidden="true" />
      </a>
    {:else}
      <p class="shrink-0 text-right text-sm text-muted-foreground max-[359px]:sr-only">
        <!-- The space sits outside the span: Svelte trims one that opens an element. -->
        Step {at} <span class="max-sm:sr-only">of {DEMO_STEPS.length}</span><span
          class="max-sm:hidden"
        >
          &nbsp;&middot; <span class="font-medium text-foreground">{DEMO_STEPS[at - 1].label}</span>
        </span>
      </p>
    {/if}
  </div>
</div>
