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
  const NOTCH = 'absolute size-6 rounded-full bg-background';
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
  <div
    class="relative border-t-2 border-dashed border-background/30 sm:border-t-0 sm:border-l-2"
    aria-hidden="true"
  >
    <span
      class={[NOTCH, 'top-0 -left-3 -translate-y-1/2 sm:top-auto sm:-bottom-3 sm:translate-y-0']}
    ></span>
    <span
      class={[
        NOTCH,
        'top-0 -right-3 -translate-y-1/2 sm:-top-3 sm:right-auto sm:-left-3 sm:translate-y-0'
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

    <!-- One punch per step, lit once it is done. -->
    <div class="flex flex-col items-end gap-2 sm:items-start">
      <div class="flex gap-1.5" aria-hidden="true">
        {#each DEMO_STEPS as { label }, i (label)}
          <span
            class={[
              'size-4 rounded-full',
              i < done ? 'bg-primary' : 'border-2 border-background/40'
            ]}
          ></span>
        {/each}
      </div>
      <p class="text-caption tabular-nums opacity-85">{done} of {total} done</p>
    </div>
  </div>
</div>
