<script lang="ts">
  import type { Snippet } from 'svelte';
  import { reveal } from '$lib/actions/reveal';

  // The frame every non-bespoke slide is built in. The opener, the closer and
  // the demo block are full-bleed and deliberately do not use it.
  interface Props {
    eyebrow: string;
    /** 1-based position in the deck, drawn as the eyebrow's numeral. */
    index: number;
    title: Snippet;
    lede?: Snippet;
    /** Sits under the lede, inside the header column. */
    aside?: Snippet;
    /** `split` puts the header beside the body; `stack` puts the body underneath. */
    layout?: 'stack' | 'split';
    children: Snippet;
  }

  let { eyebrow, index, title, lede, aside, layout = 'stack', children }: Props = $props();
  const numeral = $derived(String(index).padStart(2, '0'));
  // The split layout's header column is about half as wide, so it takes the smaller scale.
  const headingScale = $derived(
    layout === 'split' ? 'text-[clamp(2.2rem,4.6vw,3.6rem)]' : 'text-[clamp(2.4rem,6vw,4.6rem)]'
  );
</script>

{#snippet header()}
  <div use:reveal class="flex items-center gap-3.5">
    <span
      class="font-display text-[1.75rem] leading-none font-semibold text-primary-ink/40 tabular-nums"
      aria-hidden="true"
    >
      {numeral}
    </span>
    <span class="h-px w-8 shrink-0 bg-primary-ink/25" aria-hidden="true"></span>
    <p class="text-xs font-semibold tracking-[0.24em] text-primary-ink uppercase sm:text-sm">
      {eyebrow}
    </p>
  </div>
  <h2
    use:reveal={80}
    class={[
      'mt-5 font-display leading-[1.02] font-semibold tracking-tight text-balance',
      headingScale
    ]}
  >
    {@render title()}
  </h2>
  {#if lede}
    <p
      use:reveal={160}
      class="mt-6 text-lg leading-relaxed text-pretty text-muted-foreground sm:text-xl"
    >
      {@render lede()}
    </p>
  {/if}
  {#if aside}
    <div use:reveal={240} class="mt-7">{@render aside()}</div>
  {/if}
{/snippet}

{#if layout === 'split'}
  <div
    class="mx-auto grid w-full max-w-6xl items-center gap-10 px-6 py-14 lg:grid-cols-[0.92fr_1.08fr] lg:gap-16"
  >
    <div class="max-w-xl">{@render header()}</div>
    <div class="relative">{@render children()}</div>
  </div>
{:else}
  <div class="mx-auto w-full max-w-6xl px-6 py-14">
    <div class="max-w-3xl">{@render header()}</div>
    <div class="relative mt-10">{@render children()}</div>
  </div>
{/if}
