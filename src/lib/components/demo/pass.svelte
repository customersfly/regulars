<script lang="ts">
  import { cn } from '$lib/utils';
  import { DEMO_STEPS } from './steps';
  import { Button } from '$lib/components/ui/button';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CheckIcon from '@lucide/svelte/icons/check';
  import TicketIcon from '@lucide/svelte/icons/ticket';

  /**
   * The hub's status artefact: a guest pass, torn along its stub. The notch
   * circles are painted in the page background and hung half outside the
   * panel; `overflow-hidden` clips them, which is what cuts the hole.
   */
  let {
    name,
    done,
    primary,
    retentionDays
  }: {
    /** The visitor's own first name once they have signed up, else null. */
    name: string | null;
    done: number;
    primary: { href: string; label: string };
    /** How long demo data lives, stated where the visitor hands theirs over. */
    retentionDays: number;
  } = $props();

  let total = DEMO_STEPS.length;
</script>

<div class="relative overflow-hidden rounded-[2rem] border bg-card shadow-md shadow-foreground/5">
  <div class="relative px-6 pt-6 pb-7 sm:px-8">
    <div class="flex items-start justify-between gap-4">
      <div class="min-w-0">
        <!-- Tracked caps: the label printed on the pass, not a kicker over a heading. -->
        <p
          class="flex items-center gap-1.5 text-[0.65rem] font-semibold tracking-[0.24em] text-primary-ink uppercase"
        >
          <TicketIcon class="size-3.5" />
          Guest pass
        </p>
        <p class="mt-2 font-display text-2xl leading-tight font-semibold tracking-tight">
          Trattoria Sole
        </p>
      </div>
      <p class="shrink-0 text-xs text-muted-foreground">~3 min</p>
    </div>

    <div class="mt-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <p class="text-sm text-muted-foreground">
        {#if name}
          Admits <span class="font-medium text-foreground">{name}</span>: guest, then owner
        {:else}
          Admits one: guest, then owner
        {/if}
      </p>
      <p class="text-xs text-muted-foreground">{done} of {total} done</p>
    </div>

    <ol class="mt-5 flex flex-wrap gap-1.5" aria-label="Walkthrough steps">
      {#each DEMO_STEPS as { label }, i (label)}
        {@const complete = i < done}
        <li
          class={cn(
            'flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.7rem]',
            complete
              ? 'bg-primary/15 font-medium text-primary-ink'
              : 'bg-muted text-muted-foreground'
          )}
        >
          {#if complete}
            <CheckIcon class="size-3" />
            <span class="sr-only">Done:</span>
          {/if}
          {label}
        </li>
      {/each}
    </ol>

    <!-- Desktop only: below `lg` the current step card carries this same button a screen down. -->
    <Button href={primary.href} variant="cta" size="cta" class="mt-6 w-full max-lg:hidden">
      {primary.label}
      <ArrowRightIcon />
    </Button>
  </div>

  <!-- The tear. The notches hang off the stub's top edge, so they stay on the rule however the copy wraps. -->
  <div class="relative border-t border-dashed px-6 py-4 sm:px-8">
    <div
      class="absolute top-0 -left-3 size-6 -translate-y-1/2 rounded-full bg-background"
      aria-hidden="true"
    ></div>
    <div
      class="absolute top-0 -right-3 size-6 -translate-y-1/2 rounded-full bg-background"
      aria-hidden="true"
    ></div>
    <p class="text-[0.7rem] leading-relaxed text-muted-foreground">
      The email and the text are really sent. Everything you enter is deleted after {retentionDays}
      days.
    </p>
  </div>
</div>
