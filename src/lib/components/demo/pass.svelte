<script lang="ts">
  import { DEMO_STEPS } from './steps';

  /**
   * The hub's status artefact: a guest pass, printed as a charcoal ticket torn
   * into a pass and a stub. It carries no button: the lit step card below is
   * the one thing to press, at every width. The stub is punched once per step
   * finished, the punches lit, so progress reads the way a pass is marked.
   *
   * Charcoal on the light ground, like the hero; it follows the theme the same
   * way. The notches are the page's own ground showing through.
   */
  let {
    name,
    done
  }: {
    /** The visitor's own first name once they have signed up, else null. */
    name: string | null;
    done: number;
  } = $props();

  const total = DEMO_STEPS.length;

  // Tracked caps: this is a printed object (AGENTS.md).
  const PRINTED = 'text-caption font-bold tracking-[0.14em] uppercase';
  // The gift ticket's tear line (guest/ticket.svelte): 22px notches, the page's
  // own ground showing through, and dashes in the ticket's ink at 30%, stopping
  // 5px short of each notch.
  const NOTCH = 'absolute size-[22px] rounded-full bg-background';
  const TEAR = 'border-[color-mix(in_oklab,var(--background)_30%,transparent)]';
</script>

<div
  class="relative grid grid-cols-[minmax(0,1fr)] rounded-4xl bg-foreground text-background sm:grid-cols-[minmax(0,1fr)_0_auto]"
>
  <div class="flex flex-col gap-4 p-6 sm:p-8">
    <p class={[PRINTED, 'opacity-75']}>Guest pass</p>
    <p class="font-display text-[clamp(1.75rem,4vw,2.5rem)] leading-[0.9] text-balance">
      Trattoria Sole
    </p>
    <p class="mt-auto flex flex-wrap gap-x-4 gap-y-0.5 text-sm opacity-85">
      <span class="whitespace-nowrap">About 3 minutes</span>
      <span class="whitespace-nowrap">Guest, then owner</span>
    </p>
  </div>

  <!-- The perforation: across the ticket on a phone, down it from `sm`. -->
  <div class="relative" aria-hidden="true">
    <span
      class={[
        NOTCH,
        'top-0 -left-[11px] -translate-y-1/2 sm:top-auto sm:-bottom-[11px] sm:translate-y-0'
      ]}
    ></span>
    <span
      class={[
        'absolute inset-x-4 top-0 -translate-y-1/2 border-t-2 border-dashed',
        'sm:inset-x-auto sm:inset-y-4 sm:left-0 sm:-translate-x-1/2 sm:translate-y-0 sm:border-t-0 sm:border-l-2',
        TEAR
      ]}
    ></span>
    <span
      class={[
        NOTCH,
        'top-0 -right-[11px] -translate-y-1/2 sm:-top-[11px] sm:right-auto sm:-left-[11px] sm:translate-y-0'
      ]}
    ></span>
  </div>

  <div
    class="flex items-end justify-between gap-4 px-6 py-5 sm:w-36 sm:flex-col sm:items-start sm:px-6 sm:py-8"
  >
    <div class="flex min-w-0 flex-col gap-1.5">
      <p class={[PRINTED, 'opacity-75']}>Admits</p>
      <p class="truncate font-display text-2xl">{name ?? 'One'}</p>
    </div>

    <!-- One punch per step: done ones filled with the lamp, the next ringed in
         it, so the pass carries its amber from the first visit. -->
    <div class="flex flex-col items-end gap-2 sm:items-start">
      <div class="flex gap-1.5" aria-hidden="true">
        {#each DEMO_STEPS as { label }, i (label)}
          <span
            class={[
              'size-4 rounded-full',
              i < done
                ? 'bg-primary'
                : i === done
                  ? // In the dark the pass is cream, where the lamp is 1.4:1: the amber ink there.
                    'border-2 border-primary dark:border-[oklch(0.52_0.13_68)]'
                  : 'border-2 border-background/40'
            ]}
          ></span>
        {/each}
      </div>
      <p class="text-caption tabular-nums opacity-85">{done} of {total} done</p>
    </div>
  </div>
</div>
