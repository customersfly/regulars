<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import SlideShell from './slide-shell.svelte';
  import type { SlideProps } from './slides';

  const gaps = [
    {
      number: '01',
      title: 'No hook',
      copy: 'People walk past your window and order from an app instead. Nothing ever puts a reason to try you in front of them — and when they do come, they belong to the app, not to you.'
    },
    {
      number: '02',
      title: 'No reason',
      copy: 'People rarely come back on memory alone. A good offer at the right moment is what turns "we should go back there" into an order.'
    },
    {
      number: '03',
      // The old line here promised to show "the dollars it produced", which is
      // a number this product deliberately does not have (docs/decisions.md,
      // the tracked-links pivot). The complaint is the honest half of it.
      title: 'No proof',
      copy: 'Marketing money disappears into likes and impressions. You never find out which of it brought a single person back through the door.'
    }
  ];

  let { index = 0 }: SlideProps = $props();
</script>

<SlideShell eyebrow="The problem" {index}>
  {#snippet title()}
    They walk right past.<br />
    <span class="text-muted-foreground">The ones who come in forget you.</span>
  {/snippet}
  {#snippet lede()}
    Thousands of people pass your door every week and most never come in. Of those who do, most
    never come back — not because the food failed them, but because nothing invited them.
  {/snippet}

  <ol class="flex flex-col">
    {#each gaps as { number, title, copy }, i (number)}
      <li
        use:reveal={240 + i * 100}
        class="grid items-baseline gap-x-8 gap-y-2.5 border-t py-4 sm:grid-cols-[auto_1fr] lg:grid-cols-[auto_minmax(0,14rem)_1fr] lg:gap-x-12"
      >
        <p
          class="font-display text-[clamp(2.5rem,5.5vw,4.5rem)] leading-[0.8] font-semibold text-primary-ink/20 tabular-nums"
          aria-hidden="true"
        >
          {number}
        </p>
        <h3 class="font-display text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h3>
        <p
          class="max-w-xl leading-relaxed text-pretty text-muted-foreground sm:col-span-2 lg:col-span-1"
        >
          {copy}
        </p>
      </li>
    {/each}
  </ol>
</SlideShell>
