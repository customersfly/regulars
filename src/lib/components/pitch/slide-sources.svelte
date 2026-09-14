<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import SlideShell from './slide-shell.svelte';
  import type { SlideProps } from './slides';
  import BigStat from './big-stat.svelte';

  // Every figure carries its source. Vendor numbers without a traceable study
  // ("62% discover on Google", "4.5★ = 28% more clicks") are deliberately absent.
  const groups = [
    {
      title: 'How they find you',
      stats: [
        // Toast, "How guests discover new restaurants", Oct 2025, n=1,466 US adults.
        { value: '30%', label: 'walk or drive past and come in' },
        { value: '38%', label: 'hear about you from a friend' }
      ]
    },
    {
      title: 'How they decide',
      stats: [
        // BrightLocal Local Consumer Review Survey 2026, n=1,002 US adults.
        { value: '68%', label: 'need 4 stars or better before they try you' },
        { value: '74%', label: 'want a review from the last three months' },
        // Luca, "Reviews, Reputation, and Revenue", HBS working paper 12-016:
        // the effect exists for independents and not for chains.
        { value: '+5–9%', label: 'revenue per extra star — independents only' }
      ]
    },
    {
      title: 'What happens next',
      stats: [
        // Bikky first-visit cohort data (Dave's Hot Chicken): ~18% of
        // first-time guests return unprompted. One chain's cohort, so the label
        // says one chain rather than stating it as true of every restaurant.
        // The PYMNTS / Paytronix "1 in 3 pick a restaurant for an offer" figure
        // was cut: it named no report, which is the deck's own bar for a number.
        { value: '1 in 5', label: 'first-time guests came back on their own, at one chain' }
      ]
    }
  ];

  let { index = 0 }: SlideProps = $props();
</script>

<SlideShell eyebrow="Where new guests come from" {index}>
  {#snippet title()}
    They find you on the sidewalk.
    <span class="text-muted-foreground">They decide on Google.</span>
  {/snippet}
  {#snippet lede()}
    Most of your next guests walk past or hear about you — then check your reviews before they open
    the door.
  {/snippet}

  <!-- A wall of figures rather than three cards: on the espresso band the
       numbers are the slide, and card chrome around each one only makes them
       smaller. -->
  <div class="grid divide-y lg:grid-cols-3 lg:divide-x lg:divide-y-0">
    {#each groups as { title, stats }, g (title)}
      <div use:reveal={240 + g * 100} class="py-7 lg:px-8 lg:py-0 lg:first:pl-0 lg:last:pr-0">
        <p class="text-xs font-semibold tracking-[0.2em] text-muted-foreground uppercase">
          {title}
        </p>
        <div class="mt-5 flex flex-col gap-4">
          {#each stats as { value, label } (label)}
            <BigStat {value} {label} />
          {/each}
        </div>
      </div>
    {/each}
  </div>

  <p use:reveal={560} class="mt-7 border-t pt-4 text-xs leading-relaxed text-muted-foreground">
    Sources: Toast, how guests discover new restaurants (2025) · BrightLocal Local Consumer Review
    Survey (2026) · Harvard Business School, Luca · Bikky first-visit cohort data (Dave's Hot
    Chicken).
  </p>
</SlideShell>
