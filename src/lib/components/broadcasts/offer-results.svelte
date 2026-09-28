<script lang="ts">
  import { formatCount, formatPercent } from '$lib/format';
  import { rail } from '$lib/actions/rail';
  import { Badge } from '$lib/components/ui/badge';
  import * as Card from '$lib/components/ui/card';
  import * as Table from '$lib/components/ui/table';
  import type { OfferStat } from '$lib/server/campaign-stats';

  // Which offer in a set guests pick. "Offered" counts the guests who had each
  // to choose, "Picked" the guests who took it, so Picked sums to the used figure.
  let {
    offers,
    showClicks,
    showRedemptions
  }: {
    offers: OfferStat[];
    showClicks: boolean;
    showRedemptions: boolean;
  } = $props();

  // With one door, a clicks or in-store column would repeat Picked.
  let bothDoors = $derived(showClicks && showRedemptions);
</script>

<section class="flex flex-col gap-4">
  <div>
    <h3 class="text-xl font-bold tracking-tight">By offer</h3>
    <p class="mt-1 max-w-[62ch] text-caption leading-snug text-muted-foreground">
      Every guest gets to choose from all of your offers and takes one. Offered is how many guests
      had each to choose; Picked is how many took it, so the Picked column adds up to the guests who
      used their welcome gift.
    </p>
  </div>

  <!-- The cells are `whitespace-nowrap`, so the table scrolls inside the card with the `rail` fade. -->
  <Card.Root class="gap-0 py-0">
    <!-- A labelled region with tabindex="0" so a keyboard can scroll it: the ARIA scrollable-region pattern. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div
      use:rail
      class="rail-fade overflow-x-auto *:data-[slot=table-container]:overflow-visible"
      role="region"
      aria-label="Results by offer"
      tabindex="0"
    >
      <Table.Root>
        <Table.Header class="[&_tr]:border-muted">
          <Table.Row>
            <Table.Head>Offer</Table.Head>
            <Table.Head class="text-right">Offered</Table.Head>
            <Table.Head class="text-right">Picked</Table.Head>
            {#if bothDoors}
              <Table.Head class="text-right">Clicks</Table.Head>
              <Table.Head class="text-right">In store</Table.Head>
            {/if}
            <Table.Head>Use rate</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {#each offers as offer (offer.templateId)}
            {@const retired = offer.retiredAt !== null}
            <Table.Row
              class={['border-muted hover:bg-transparent', retired && 'text-muted-foreground']}
            >
              <!-- A description is prose, so it wraps. -->
              <!-- The row's header, as in the results page's source table. -->
              <Table.Head
                scope="row"
                class={[
                  'max-w-64 min-w-40 align-top text-sm font-normal whitespace-normal',
                  retired ? 'text-muted-foreground' : 'text-foreground'
                ]}
              >
                {offer.description}
                {#if retired}
                  <Badge variant="off" size="sm" class="ms-2 bg-muted align-middle font-bold">
                    Retired
                  </Badge>
                {/if}
              </Table.Head>
              <Table.Cell class="text-right tabular-nums">{formatCount(offer.issued)}</Table.Cell>
              <Table.Cell class="text-right tabular-nums">{formatCount(offer.picked)}</Table.Cell>
              {#if bothDoors}
                <Table.Cell class="text-right tabular-nums">{formatCount(offer.clicked)}</Table.Cell
                >
                <Table.Cell class="text-right tabular-nums"
                  >{formatCount(offer.redeemed)}</Table.Cell
                >
              {/if}
              <Table.Cell>
                {#if offer.rate === null}
                  <span class="text-muted-foreground">Not yet</span>
                {:else}
                  <span class="font-bold tabular-nums">{formatPercent(offer.rate)}</span>
                {/if}
                <span class="block text-xs text-muted-foreground tabular-nums">
                  {formatCount(offer.used)} of {formatCount(offer.issued)}
                </span>
                <!-- `aria-hidden`: the fraction is stated in full on the two lines above. -->
                <div
                  class="mt-1.5 h-1.5 w-20 overflow-hidden rounded-full bg-muted"
                  aria-hidden="true"
                >
                  <div
                    class="h-full rounded-full bg-foreground transition-[width] duration-500 motion-reduce:transition-none"
                    style:width="{(offer.rate ?? 0) * 100}%"
                  ></div>
                </div>
              </Table.Cell>
            </Table.Row>
          {/each}
        </Table.Body>
      </Table.Root>
    </div>
  </Card.Root>
</section>
