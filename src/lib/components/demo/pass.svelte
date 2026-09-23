<script lang="ts">
  import { DEMO_STEPS } from './steps';
  import { Button } from '$lib/components/ui/button';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';

  /**
   * The hub's status artefact: a guest pass, printed as a charcoal block with
   * one flat amber disc in the corner. The header keeps its right padding so
   * no line ever runs over the disc.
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

<div
  class="relative flex flex-col gap-5 overflow-hidden rounded-[2rem] bg-charcoal p-6 text-charcoal-foreground sm:p-8"
>
  <div
    class="absolute -top-12 -right-12 size-36 rounded-full bg-primary sm:-top-16 sm:-right-16 sm:size-52"
    aria-hidden="true"
  ></div>

  <div class="relative flex flex-col gap-3 pr-20 sm:pr-32">
    <p class="text-sm font-bold">Guest pass</p>
    <p class="font-display text-[clamp(1.75rem,4vw,2.5rem)] leading-[0.9]">Trattoria Sole</p>
    <div class="flex flex-wrap gap-x-4 gap-y-1 text-sm text-charcoal-foreground/75">
      <span>~3 min</span>
      <span>
        {#if name}
          Admits <span class="font-medium text-charcoal-foreground">{name}</span>: guest, then owner
        {:else}
          Admits one: guest, then owner
        {/if}
      </span>
      <span>{done} of {total} done</span>
    </div>
  </div>

  <!-- Desktop only: below `lg` the current step card carries this same button a screen down. -->
  <Button href={primary.href} variant="cta" size="cta" class="relative self-start max-lg:hidden">
    {primary.label}
    <ArrowRightIcon />
  </Button>

  <p class="relative text-[13px] leading-relaxed text-charcoal-foreground/75">
    The email and the text are really sent. Everything you enter is deleted after {retentionDays}
    days.
  </p>
</div>
