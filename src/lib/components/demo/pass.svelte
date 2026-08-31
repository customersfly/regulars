<script lang="ts">
  import { cn } from '$lib/utils';
  import { DEMO_STEPS } from './steps';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CheckIcon from '@lucide/svelte/icons/check';
  import TicketIcon from '@lucide/svelte/icons/ticket';

  /**
   * The hub's status artefact: a guest pass, torn along its stub.
   *
   * It is the one place on the page that answers "how far am I?" and "what do I
   * press?" together, which is why the primary button lives inside it rather
   * than under the headline — a visitor returning mid-walkthrough (the cookie
   * outlives the tab) opens the hub needing exactly those two answers.
   *
   * The notch circles are painted in the page background and hung half outside
   * the panel; `overflow-hidden` clips each to the half that lands inside, which
   * is what cuts the hole. Same trick as the landing page's demo ticket.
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
  let percent = $derived((done / total) * 100);
</script>

<div
  class="relative grain overflow-hidden rounded-[2rem] border bg-card shadow-2xl shadow-foreground/10"
>
  <div class="relative px-6 pt-6 pb-7 sm:px-8">
    <div class="flex items-start justify-between gap-4">
      <div>
        <p
          class="flex items-center gap-1.5 text-[0.65rem] font-semibold tracking-[0.24em] text-primary-ink uppercase"
        >
          <TicketIcon class="size-3.5" />
          Guest pass
        </p>
        <p class="mt-2 font-display text-2xl leading-tight font-semibold tracking-tight">
          Trattoria Sole
        </p>
        <p class="mt-1 text-sm text-muted-foreground">
          {#if name}
            Admits <span class="font-medium text-foreground">{name}</span> — guest, then owner
          {:else}
            Admits one — guest, then owner
          {/if}
        </p>
      </div>
      <p
        class="shrink-0 rounded-full bg-muted px-2.5 py-1 text-[0.7rem] font-medium text-muted-foreground"
      >
        ~3 min
      </p>
    </div>

    <div class="mt-6">
      <div class="flex items-baseline justify-between gap-3">
        <p class="text-sm font-semibold">
          {done} of {total} steps done
        </p>
        <p class="text-xs text-muted-foreground">
          {done === total ? 'Walkthrough complete' : `${total - done} to go`}
        </p>
      </div>
      <div class="mt-2 h-2 overflow-hidden rounded-full bg-muted">
        <div
          class="h-full rounded-full bg-primary transition-[width] duration-700 ease-out"
          style="width: {percent}%"
        ></div>
      </div>
      <ol class="mt-3 flex flex-wrap gap-1.5">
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
            {/if}
            {label}
          </li>
        {/each}
      </ol>
    </div>

    <a
      href={primary.href}
      class="group mt-6 inline-flex h-12 w-full items-center justify-center gap-2.5 rounded-full bg-primary pr-2 pl-6 text-base font-semibold text-primary-foreground shadow-lg shadow-primary/25 transition-all hover:-translate-y-0.5 hover:shadow-xl hover:shadow-primary/30"
    >
      {primary.label}
      <span
        class="flex size-8 items-center justify-center rounded-full bg-primary-foreground/15 transition-transform duration-300 group-hover:translate-x-0.5"
      >
        <ArrowRightIcon class="size-4" />
      </span>
    </a>
  </div>

  <!-- The tear. The notches hang off the stub's own top edge rather than a
       fixed offset from the bottom, so they stay on the rule whatever the
       stub's copy wraps to. -->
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
