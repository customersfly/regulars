<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import { Badge } from '$lib/components/ui/badge';
  import type { SlideProps } from './slides';

  // Only in the deck when the prospect has competitor figures (see deck.ts),
  // so `block` is present whenever this renders; the fallbacks are for types.
  let { prospect = null }: SlideProps = $props();

  const block = $derived(prospect?.block ?? []);
  const max = $derived(Math.max(1, ...block.map((b) => b.reviews)));
  const you = $derived(block.find((b) => b.you));
  const leader = $derived(
    block.filter((b) => !b.you).reduce<(typeof block)[number] | undefined>(
      (best, b) => (best && best.reviews >= b.reviews ? best : b),
      undefined
    )
  );
  const gap = $derived(you && leader ? leader.reviews - you.reviews : 0);
  const topRating = $derived(Math.max(...block.map((b) => b.rating)));

  // The sentence is built from the data so it stays true when the numbers
  // are refreshed: ahead on reviews, level on stars, or simply behind.
  const ratingLine = $derived(
    !you
      ? ''
      : you.rating >= topRating
        ? `${prospect?.shortName} has the best rating on the block`
        : topRating - you.rating <= 0.2
          ? `${prospect?.shortName} is rated as well as anyone on the block`
          : `${prospect?.shortName} is close on rating`
  );
</script>

<div class="mx-auto grid w-full max-w-6xl items-center gap-12 px-6 py-16 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16">
  <div class="max-w-xl">
    <p use:reveal class="text-sm font-semibold tracking-[0.2em] text-primary-ink uppercase">
      Your block
    </p>
    <h2
      use:reveal={80}
      class="mt-4 font-display text-[clamp(2.2rem,5.5vw,3.8rem)] leading-[1.06] font-semibold tracking-tight text-balance"
    >
      Three pizzerias on one corner. Reviews pick the winner.
    </h2>
    <p use:reveal={160} class="mt-6 text-lg leading-relaxed text-pretty text-muted-foreground">
      {#if you && leader && gap > 0}
        {ratingLine} — but {leader.name} has {gap} more reviews, and 74% of diners want a fresh
        one. Every order through the loop is a review request.
      {:else if you}
        {ratingLine}, and leads on reviews. Keeping that lead takes a fresh review every week —
        every order through the loop is a review request.
      {/if}
    </p>
    {#if prospect?.blockNote}
      <p use:reveal={240} class="mt-6 text-sm leading-relaxed text-muted-foreground">
        {prospect.blockNote}
      </p>
    {/if}
  </div>

  <!-- review-count chart: hand-rolled so it renders server-side -->
  <div use:reveal={200} class="relative">
    <div class="absolute -inset-8 rounded-[3rem] bg-primary/10 blur-3xl"></div>
    <div class="relative rounded-3xl border bg-card p-5 shadow-xl shadow-foreground/8 sm:p-6">
      <div class="flex items-baseline justify-between">
        <p class="text-sm font-semibold">Google reviews</p>
        <p class="text-xs text-muted-foreground">{prospect?.town} · read Aug 2026</p>
      </div>
      <ol class="mt-5 flex flex-col gap-3.5" aria-label="Google review counts on the block">
        {#each block as entry (entry.name)}
          <li>
            <div class="flex items-baseline justify-between gap-3 text-sm">
              <span class={['flex items-center gap-2', entry.you && 'font-semibold']}>
                {entry.name}
                {#if entry.you}
                  <Badge variant="secondary" class="rounded-full px-2 py-0 text-[0.65rem]">you</Badge>
                {/if}
              </span>
              <span class="shrink-0 text-muted-foreground tabular-nums">
                <span aria-hidden="true">★</span>
                {entry.rating.toFixed(1)}
                <span class="mx-1 text-muted-foreground/50">·</span>
                <span class={[entry.you && 'font-semibold text-foreground']}>{entry.reviews}</span>
              </span>
            </div>
            <div class="mt-1.5 h-3 rounded-full bg-muted">
              <div
                class={['h-full rounded-full', entry.you ? 'bg-primary' : 'bg-primary/35']}
                style="width: {(entry.reviews / max) * 100}%"
              ></div>
            </div>
          </li>
        {/each}
      </ol>
    </div>
  </div>
</div>
