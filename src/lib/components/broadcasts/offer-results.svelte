<script lang="ts">
  import { formatCount, formatPercent } from '$lib/format';
  import { Badge } from '$lib/components/ui/badge';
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
    <h3 class="text-lg font-bold">By offer</h3>
    <p class="mt-1 max-w-[62ch] text-[13px] leading-snug text-muted-foreground">
      Every guest chooses one of your offers. Offered is how many guests had each to choose; Picked
      is how many took it.
    </p>
  </div>

  <div class="overflow-x-auto rounded-3xl bg-card shadow-hard">
    <Table.Root aria-label="Results by offer">
      <Table.Header>
        <Table.Row>
          <Table.Head>Offer</Table.Head>
          <Table.Head class="text-right">Offered</Table.Head>
          <Table.Head class="text-right">Picked</Table.Head>
          {#if bothDoors}
            <Table.Head class="text-right">Clicks</Table.Head>
            <Table.Head class="text-right">In store</Table.Head>
          {/if}
          <Table.Head class="text-right">Use rate</Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#each offers as offer (offer.templateId)}
          {@const retired = offer.retiredAt !== null}
          <Table.Row class={retired ? 'text-muted-foreground' : ''}>
            <!-- A description is prose, so it wraps. -->
            <Table.Cell class="max-w-64 min-w-40 whitespace-normal">
              {offer.description}
              {#if retired}
                <Badge variant="off" size="sm" class="ms-2 align-middle">Retired</Badge>
              {/if}
            </Table.Cell>
            <Table.Cell class="text-right tabular-nums">{formatCount(offer.issued)}</Table.Cell>
            <Table.Cell class="text-right tabular-nums">{formatCount(offer.picked)}</Table.Cell>
            {#if bothDoors}
              <Table.Cell class="text-right tabular-nums">{formatCount(offer.clicked)}</Table.Cell>
              <Table.Cell class="text-right tabular-nums">{formatCount(offer.redeemed)}</Table.Cell>
            {/if}
            <Table.Cell class="text-right tabular-nums">
              <span class="font-bold">
                {offer.rate === null ? 'Not yet' : formatPercent(offer.rate)}
              </span>
              <span class="block text-[11px] text-muted-foreground">
                {formatCount(offer.used)} of {formatCount(offer.issued)}
              </span>
            </Table.Cell>
          </Table.Row>
        {/each}
      </Table.Body>
    </Table.Root>
  </div>
</section>
