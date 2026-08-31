<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import { Badge } from '$lib/components/ui/badge';
  import SlideShell from './slide-shell.svelte';
  import BigStat from './big-stat.svelte';
  import type { SlideProps } from './slides';

  // Only in the deck when the prospect has competitor figures (see deck.ts),
  // so `block` is present whenever this renders; the fallbacks are for types.
  let { prospect = null, index = 0 }: SlideProps = $props();

  const block = $derived(prospect?.block ?? []);
  const max = $derived(Math.max(1, ...block.map((b) => b.reviews)));
  const you = $derived(block.find((b) => b.you));
  const leader = $derived(
    block
      .filter((b) => !b.you)
      .reduce<(typeof block)[number] | undefined>(
        (best, b) => (best && best.reviews >= b.reviews ? best : b),
        undefined
      )
  );
  const gap = $derived(you && leader ? leader.reviews - you.reviews : 0);
  const topRating = $derived(Math.max(...block.map((b) => b.rating)));

  // Both the heading and the sentence are built from the data so they stay true
  // when the numbers are refreshed — the heading counted three restaurants for
  // one prospect once, on a block that had four.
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

<SlideShell eyebrow="Your block" {index} layout="split">
  {#snippet title()}
    {block.length} restaurants, one block.<br />
    <span class="text-primary-ink">Reviews pick the winner.</span>
  {/snippet}
  {#snippet lede()}
    {#if you && leader && gap > 0}
      {ratingLine} — but {leader.name} has {gap} more reviews, and 74% of diners want a fresh one.
      Every click on an ordering link becomes a review request.
    {:else if you}
      {ratingLine}, and leads on reviews. Keeping that lead takes a fresh one every week — and
      every click on an ordering link becomes a review request.
    {/if}
  {/snippet}

  <div class="relative">
    <div class="absolute -inset-8 rounded-[3rem] bg-primary/10 blur-3xl" aria-hidden="true"></div>
    <div class="relative rounded-3xl border bg-card p-6 shadow-xl shadow-foreground/8 sm:p-8">
      <div class="flex items-baseline justify-between gap-3">
        <p class="text-sm font-semibold">Google reviews</p>
        <p class="text-xs text-muted-foreground">{prospect?.town} · read Aug 2026</p>
      </div>

      {#if gap > 0}
        <BigStat
          class="mt-5"
          value={String(gap)}
          label="reviews between you and the busiest listing on the block"
        />
      {/if}

      <!-- review-count chart: hand-rolled so it renders server-side -->
      <ol class="mt-7 flex flex-col gap-4" aria-label="Google review counts on the block">
        {#each block as entry (entry.name)}
          <li>
            <div class="flex items-baseline justify-between gap-3 text-sm">
              <span class={['flex items-center gap-2', entry.you && 'font-semibold']}>
                {entry.name}
                {#if entry.you}
                  <Badge variant="secondary" class="rounded-full px-2 py-0 text-[0.65rem]">
                    you
                  </Badge>
                {/if}
              </span>
              <span class="shrink-0 text-muted-foreground tabular-nums">
                <span aria-hidden="true">★</span>
                {entry.rating.toFixed(1)}
                <span class="mx-1 text-muted-foreground/50">·</span>
                <span class={[entry.you && 'font-semibold text-foreground']}>{entry.reviews}</span>
              </span>
            </div>
            <div class="mt-2 h-4 rounded-full bg-muted">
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

  {#if prospect?.blockNote}
    <p use:reveal={320} class="mt-5 text-sm leading-relaxed text-muted-foreground">
      {prospect.blockNote}
    </p>
  {/if}
</SlideShell>
