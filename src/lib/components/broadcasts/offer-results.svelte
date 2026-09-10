<script lang="ts">
  import { Badge } from '$lib/components/ui/badge';
  import * as Table from '$lib/components/ui/table';
  import type { OfferStat } from '$lib/server/campaign-stats';

  /**
   * How each offer in a set is doing — the question a set makes askable.
   *
   * The tiles above count *guests reached*: one offer row per guest, whichever
   * gifts were on it. These count *gifts used*, grouped by the offer they came
   * from, which is the only way to answer "do guests take the dessert or the
   * starter" (decisions.md §52). The two do not sum to each other, and the
   * caption says so rather than leaving an owner to notice.
   *
   * Drawn only where the set has ever been plural. One offer's numbers are the
   * tiles' numbers, and a table repeating them would be a second answer to a
   * question already on the page.
   */

  let {
    offers,
    showClicks,
    showRedemptions
  }: {
    offers: OfferStat[];
    /** The restaurant has an online door, so clicks are a figure at all. */
    showClicks: boolean;
    /** …and a counter, so in-store redemptions are. */
    showRedemptions: boolean;
  } = $props();

  const num = new Intl.NumberFormat('en-US');
  const pct = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 0 });

  /** What the rate is over, named the way the tiles name it. */
  let rateLabel = $derived(
    showClicks && showRedemptions ? 'Use rate' : showRedemptions ? 'Redemption rate' : 'Click rate'
  );
</script>

<section class="flex flex-col gap-4">
  <div>
    <h3 class="font-display text-xl font-semibold tracking-tight">By offer</h3>
    <p class="mt-1 max-w-prose text-sm leading-relaxed text-muted-foreground">
      Each guest is given every offer at once, so these count gifts rather than guests — they will
      not add up to the totals above, and that is the point: this is which of your offers guests
      actually take.
    </p>
  </div>

  <!-- Wrapped, because the cells are `whitespace-nowrap`: in a narrow column
       an unwrapped table quietly clips its right-hand figures instead of
       scrolling. -->
  <div class="overflow-x-auto rounded-xl ring-1 ring-foreground/10">
    <Table.Root>
      <Table.Header>
        <Table.Row>
          <Table.Head>Offer</Table.Head>
          <Table.Head class="text-right">Sent</Table.Head>
          {#if showClicks}
            <Table.Head class="text-right">Clicks</Table.Head>
          {/if}
          {#if showRedemptions}
            <Table.Head class="text-right">In store</Table.Head>
          {/if}
          <Table.Head class="text-right">{rateLabel}</Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#each offers as offer (offer.templateId)}
          {@const counted = showClicks && showRedemptions ? offer.used : showRedemptions ? offer.redeemed : offer.clicked}
          <Table.Row class={offer.retiredAt !== null ? 'text-muted-foreground' : ''}>
            <Table.Cell class="max-w-64 truncate whitespace-normal">
              {offer.description}
              {#if offer.retiredAt !== null}
                <Badge variant="outline" class="ms-2 align-middle text-[10px]">Retired</Badge>
              {/if}
            </Table.Cell>
            <Table.Cell class="text-right tabular-nums">{num.format(offer.issued)}</Table.Cell>
            {#if showClicks}
              <Table.Cell class="text-right tabular-nums">{num.format(offer.clicked)}</Table.Cell>
            {/if}
            {#if showRedemptions}
              <Table.Cell class="text-right tabular-nums">{num.format(offer.redeemed)}</Table.Cell>
            {/if}
            <Table.Cell class="text-right">
              <!-- The figure, then the same figure as a shape. No rate until
                   something has been sent: no rate is not a bad rate. -->
              <span class="tabular-nums">
                {offer.rate === null ? '—' : pct.format(offer.rate)}
              </span>
              <span class="block text-[11px] text-muted-foreground tabular-nums">
                {num.format(counted)} of {num.format(offer.issued)}
              </span>
              <div class="mt-1.5 ms-auto h-1.5 w-20 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <div
                  class="h-full rounded-full transition-[width] duration-500"
                  style="width: {(offer.rate ?? 0) * 100}%; background-color: var(--chart-2)"
                ></div>
              </div>
            </Table.Cell>
          </Table.Row>
        {/each}
      </Table.Body>
    </Table.Root>
  </div>
</section>
