<script lang="ts">
  import { formatCount, formatPercent } from '#lib/format.js';
  import { rail } from '#lib/actions/rail.js';
  import { Badge } from '#lib/components/ui/badge/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import * as Table from '#lib/components/ui/table/index.js';
  import type { OfferStat } from '#lib/server/campaign-stats.js';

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
    <Card.Title level={3}>By offer</Card.Title>
    <p class="mt-1 max-w-[62ch] text-caption leading-snug text-muted-foreground">
      Every guest gets to choose from all of your offers and takes one. Offered is how many guests
      had each to choose; Picked is how many took it, so the Picked column adds up to the guests who
      used their welcome gift.
    </p>
  </div>

  <!-- On a phone each offer is a stacked row, so no column hides under the fade. -->
  <Card.Root class="p-5 sm:hidden">
    <ul class="flex flex-col divide-y divide-muted">
      {#each offers as offer (offer.templateId)}
        {@const retired = offer.retiredAt !== null}
        <li class="flex flex-col gap-1.5 py-3.5 first:pt-0 last:pb-0">
          <p
            class={[
              'text-sm text-pretty',
              retired ? 'text-muted-foreground' : 'font-medium text-foreground'
            ]}
          >
            {offer.description}
            {#if retired}
              <Badge variant="muted" size="sm" class="ms-1.5 align-middle">Retired</Badge>
            {/if}
          </p>
          <p class="text-caption text-muted-foreground tabular-nums">
            {[
              `Offered ${formatCount(offer.issued)}`,
              `Picked ${formatCount(offer.picked)}`,
              ...(bothDoors
                ? [
                    `${formatCount(offer.clicked)} clicks`,
                    `${formatCount(offer.redeemed)} in store`
                  ]
                : [])
            ].join(' · ')}
          </p>
          <div class="flex items-center gap-3">
            <div class="h-1.5 w-20 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <div
                class="h-full rounded-full bg-foreground transition-[width] duration-500 motion-reduce:transition-none"
                style:width="{(offer.rate ?? 0) * 100}%"
              ></div>
            </div>
            <p class="text-caption tabular-nums">
              {#if offer.rate === null}
                <span class="text-muted-foreground">Not used yet</span>
              {:else}
                <span class="font-bold">{formatPercent(offer.rate)}</span>
                <span class="text-muted-foreground">
                  used, {formatCount(offer.used)} of {formatCount(offer.issued)}
                </span>
              {/if}
            </p>
          </div>
        </li>
      {/each}
    </ul>
  </Card.Root>

  <!-- The cells are `whitespace-nowrap`, so the table scrolls inside the card with the `rail` fade. -->
  <Card.Root class="hidden gap-0 py-0 sm:flex">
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
                  <Badge variant="muted" size="sm" class="ms-2 align-middle">Retired</Badge>
                {/if}
              </Table.Head>
              <Table.Cell class="text-right tabular-nums">{formatCount(offer.issued)}</Table.Cell>
              <Table.Cell class="text-right tabular-nums">{formatCount(offer.picked)}</Table.Cell>
              {#if bothDoors}
                <Table.Cell class="text-right tabular-nums">
                  {formatCount(offer.clicked)}
                </Table.Cell>
                <Table.Cell class="text-right tabular-nums">
                  {formatCount(offer.redeemed)}
                </Table.Cell>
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
