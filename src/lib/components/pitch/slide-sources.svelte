<script lang="ts">
  import { reveal } from '#lib/attachments/reveal.js';
  import SlideShell from './slide-shell.svelte';

  let { index }: { index: number } = $props();

  // Every figure carries its source. Vendor numbers without a traceable study are left out.
  const groups = [
    {
      title: 'How they find you',
      stats: [
        // Toast, "How guests discover new restaurants", Oct 2025, n=1,466 US adults.
        { value: '30%', label: 'walk or drive past and come in' },
        { value: '38%', label: 'hear about you from a friend' },
      ],
    },
    {
      title: 'How they decide',
      stats: [
        // BrightLocal Local Consumer Review Survey 2026, n=1,002 US adults.
        { value: '68%', label: 'need 4 stars or better before they try you' },
        { value: '74%', label: 'want a review from the last three months' },
      ],
    },
    {
      title: 'What happens next',
      stats: [
        // Bikky first-visit cohort data (Dave's Hot Chicken): about 18% of first-time guests
        // return unprompted. One chain's cohort, so the label says one chain.
        { value: '1 in 5', label: 'first-time guests came back on their own, at one chain' },
      ],
    },
  ];
</script>

<SlideShell eyebrow="Where new guests come from" {index}>
  {#snippet title()}
    They find you on the sidewalk.
    <span class="text-muted-foreground">They decide on Google.</span>
  {/snippet}
  {#snippet lede()}
    Most of your next guests walk past or hear about you, then check your reviews before they open
    the door.
  {/snippet}

  <div class="grid gap-4 lg:grid-cols-3">
    {#each groups as { title, stats }, g (title)}
      <div {@attach reveal(240 + g * 100)} class="rounded-3xl bg-background p-5 shadow-hard">
        <p class="font-bold">{title}</p>
        <div class="mt-4 flex flex-col gap-3.5">
          {#each stats as { value, label } (label)}
            <!-- Charcoal, not amber: amber is the lamp, never a run of figures. -->
            <div>
              <p class="font-display text-[clamp(2rem,4.2vw,3rem)] leading-[0.85]">{value}</p>
              <p class="mt-2.5 text-sm leading-snug text-pretty text-muted-foreground">{label}</p>
            </div>
          {/each}
        </div>
      </div>
    {/each}
  </div>

  <p {@attach reveal(560)} class="mt-6 text-xs leading-normal text-muted-foreground">
    Sources: Toast, how guests discover new restaurants (2025) · BrightLocal Local Consumer Review
    Survey (2026) · Bikky first-visit cohort data (Dave’s Hot Chicken).
  </p>
</SlideShell>
