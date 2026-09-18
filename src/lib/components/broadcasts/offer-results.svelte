<script lang="ts">
  import { rail } from '$lib/actions/rail';
  import { CARD_TITLE, HINT } from './lamp';
  import type { OfferStat } from '$lib/server/campaign-stats';

  // Which offer in a set guests pick. "Offered" counts the guests who had each
  // to choose, "Picked" the guests who took it, so Picked sums to the tiles' used figure.

  let {
    offers,
    showClicks,
    showRedemptions
  }: {
    offers: OfferStat[];
    showClicks: boolean;
    showRedemptions: boolean;
  } = $props();

  const num = new Intl.NumberFormat('en-US');
  const pct = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 0 });

  // A head and a cell, written once: the columns must line up on both rows.
  const HEAD = 'px-4 py-3.5 text-left text-xs font-bold text-muted-foreground';
  const CELL = 'px-4 py-3.5 align-top';
</script>

<section class="flex flex-col gap-4">
  <div>
    <h3 class={CARD_TITLE}>By offer</h3>
    <p class="mt-1 max-w-[62ch] {HINT}">
      Every guest gets to choose from all of your offers and takes one. Offered is how many guests
      had each to choose; Picked is how many took it, so the Picked column adds up to the guests who
      used their welcome gift.
    </p>
  </div>

  <!-- The cells are `whitespace-nowrap`, so the table scrolls inside the card with the `rail` fade. -->
  <div class="overflow-hidden rounded-3xl bg-card shadow-hard">
    <!-- A labelled region with tabindex="0" so a keyboard can scroll it: the ARIA scrollable-region pattern. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div
      use:rail
      class="overflow-x-auto rail-fade focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      role="region"
      aria-label="Results by offer"
      tabindex="0"
    >
      <table class="w-full border-collapse text-sm">
        <thead>
          <tr class="border-b-2 border-muted">
            <th scope="col" class={HEAD}>Offer</th>
            <th scope="col" class="{HEAD} text-right">Offered</th>
            <th scope="col" class="{HEAD} text-right">Picked</th>
            {#if showClicks && showRedemptions}
              <th scope="col" class="{HEAD} text-right">Clicks</th>
              <th scope="col" class="{HEAD} text-right">In store</th>
            {/if}
            <th scope="col" class={HEAD}>Use rate</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-muted">
          {#each offers as offer (offer.templateId)}
            {@const counted =
              showClicks && showRedemptions
                ? offer.used
                : showRedemptions
                  ? offer.redeemed
                  : offer.clicked}
            <tr class={offer.retiredAt !== null ? 'text-muted-foreground' : ''}>
              <td class="{CELL} max-w-64">
                {offer.description}
                {#if offer.retiredAt !== null}
                  <span
                    class="ms-2 inline-flex rounded-full border border-border px-2 py-0.5 align-middle text-[11px] font-bold"
                  >
                    Retired
                  </span>
                {/if}
              </td>
              <td class="{CELL} text-right tabular-nums">{num.format(offer.issued)}</td>
              <td class="{CELL} text-right tabular-nums">{num.format(offer.used)}</td>
              {#if showClicks && showRedemptions}
                <!-- With one door, a second column would repeat Picked. -->
                <td class="{CELL} text-right tabular-nums">{num.format(offer.clicked)}</td>
                <td class="{CELL} text-right tabular-nums">{num.format(offer.redeemed)}</td>
              {/if}
              <td class={CELL}>
                {#if offer.rate === null}
                  <span class="text-muted-foreground">Not yet</span>
                {:else}
                  <span class="font-bold tabular-nums">{pct.format(offer.rate)}</span>
                {/if}
                <span
                  class="block text-[11px] whitespace-nowrap text-muted-foreground tabular-nums"
                >
                  {num.format(counted)} of {num.format(offer.issued)}
                </span>
                <!-- `aria-hidden`: the fraction is stated in full on the two lines above. -->
                <div
                  class="mt-1.5 h-1.5 w-20 overflow-hidden rounded-full bg-muted"
                  aria-hidden="true"
                >
                  <div
                    class="h-full rounded-full bg-foreground transition-[width] duration-500"
                    style="width: {(offer.rate ?? 0) * 100}%"
                  ></div>
                </div>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </div>
</section>
