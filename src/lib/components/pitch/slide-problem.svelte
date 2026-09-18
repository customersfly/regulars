<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import SlideShell from './slide-shell.svelte';
  import type { SlideProps } from './slides';

  const gaps = [
    {
      number: '01',
      title: 'No hook',
      copy: 'People walk past your window and order from an app instead. Nothing ever puts a reason to try you in front of them, and when they do come, they belong to the app, not to you.',
      // Card, peach, lilac: the three surfaces a light slide is allowed.
      surface: 'bg-card shadow-hard'
    },
    {
      number: '02',
      title: 'No reason',
      copy: 'People rarely come back on memory alone. A good offer at the right moment is what turns "we should go back there" into an order.',
      surface: 'bg-[var(--peach)]'
    },
    {
      number: '03',
      // No revenue claim: the product deliberately has no such number.
      title: 'No proof',
      copy: 'Marketing money disappears into likes and impressions. You never find out which of it brought a single person back through the door.',
      surface: 'bg-[var(--lilac)]'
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
    never come back, not because the food failed them, but because nothing invited them.
  {/snippet}

  <ol class="grid gap-4 sm:grid-cols-3">
    {#each gaps as { number, title, copy, surface }, i (number)}
      <li
        use:reveal={240 + i * 100}
        class={['flex flex-col justify-between gap-6 rounded-[2rem] p-7 sm:min-h-[19rem]', surface]}
      >
        <p class="font-display text-[clamp(4rem,7vw,6.5rem)] leading-[0.75]" aria-hidden="true">
          {number}
        </p>
        <div>
          <h3 class="font-display text-[clamp(1.6rem,2.4vw,2.25rem)] leading-[0.95]">{title}</h3>
          <p class="mt-2.5 leading-[1.5] text-pretty">{copy}</p>
        </div>
      </li>
    {/each}
  </ol>
</SlideShell>
