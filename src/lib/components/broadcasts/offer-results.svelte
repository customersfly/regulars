<script lang="ts">
  import { rail } from '$lib/actions/rail';
  import { Badge } from '$lib/components/ui/badge';
  import * as Table from '$lib/components/ui/table';
  import type { OfferStat } from '$lib/server/campaign-stats';

  /**
   * Which offer in a set guests actually pick — the question a set makes
   * askable.
   *
   * Every guest is given every active offer and takes one (decisions.md §52).
   * So "Offered" counts the guests who had each to choose, "Picked" counts the
   * guests who took it, and the Picked column adds up to the guests who used
   * their welcome gift — the figure in the tiles above. The caption says so.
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
</script>

<section class="flex flex-col gap-4">
  <div>
    <h3 class="font-display text-xl font-semibold tracking-tight">By offer</h3>
    <p class="mt-1 max-w-prose text-sm leading-relaxed text-muted-foreground">
      Every guest gets to choose from all of your offers and takes one. Offered is how many guests
      had each to choose; Picked is how many took it, so the Picked column adds up to the guests who
      used their welcome gift.
    </p>
  </div>

  <!-- Wrapped, because the cells are `whitespace-nowrap`: in a narrow column
       an unwrapped table quietly clips its right-hand figures instead of
       scrolling. The ring sits on the outer box and the scroller carries the
       `rail` fade, so a clipped Use rate column says so at the edge instead of
       ending mid-figure. -->
  <div class="rounded-xl ring-1 ring-foreground/10">
    <!-- A focusable region, so a keyboard can scroll a table wider than the
         column (a plain div with overflow is unreachable without a mouse).
         The scrollable-region pattern the compiler's rule does not know:
         a labelled region with tabindex="0" is what the ARIA authoring
         practices prescribe for exactly this. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div
      use:rail
      class="rail-fade overflow-x-auto rounded-xl focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      role="region"
      aria-label="Results by offer"
      tabindex="0"
    >
    <Table.Root>
      <Table.Header>
        <Table.Row>
          <Table.Head>Offer</Table.Head>
          <Table.Head class="text-right">Offered</Table.Head>
          <Table.Head class="text-right">Picked</Table.Head>
          {#if showClicks && showRedemptions}
            <Table.Head class="text-right">Clicks</Table.Head>
            <Table.Head class="text-right">In store</Table.Head>
          {/if}
          <!-- "Use rate", the words the Results tile and the automation's own
               tiles use for the same ratio; "Take-up" was a third name. -->
          <Table.Head class="text-right">Use rate</Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#each offers as offer (offer.templateId)}
          {@const counted =
            showClicks && showRedemptions
              ? offer.used
              : showRedemptions
                ? offer.redeemed
                : offer.clicked}
          <Table.Row class={offer.retiredAt !== null ? 'text-muted-foreground' : ''}>
            <Table.Cell class="max-w-64 truncate whitespace-normal">
              {offer.description}
              {#if offer.retiredAt !== null}
                <Badge variant="outline" class="ms-2 align-middle text-[10px]">Retired</Badge>
              {/if}
            </Table.Cell>
            <Table.Cell class="text-right tabular-nums">{num.format(offer.issued)}</Table.Cell>
            <Table.Cell class="text-right tabular-nums">{num.format(offer.used)}</Table.Cell>
            {#if showClicks && showRedemptions}
              <!-- Only where there are two doors: with one, every pick came
                   through it and a second column would repeat Picked. -->
              <Table.Cell class="text-right tabular-nums">{num.format(offer.clicked)}</Table.Cell>
              <Table.Cell class="text-right tabular-nums">{num.format(offer.redeemed)}</Table.Cell>
            {/if}
            <Table.Cell class="text-right">
              <!-- The figure, then the same figure as a shape. No rate until
                   something has been offered: no rate is not a bad rate. -->
              <span class="tabular-nums">
                {offer.rate === null ? '—' : pct.format(offer.rate)}
              </span>
              <span class="block text-[11px] text-muted-foreground tabular-nums">
                {num.format(counted)} of {num.format(offer.issued)}
              </span>
              <div
                class="ms-auto mt-1.5 h-1.5 w-20 overflow-hidden rounded-full bg-muted"
                aria-hidden="true"
              >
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
  </div>
</section>
