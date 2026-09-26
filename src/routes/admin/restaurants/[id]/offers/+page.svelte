<script lang="ts">
  import { formatCount, formatPercent } from '$lib/format';
  import { redeemsInStore } from '$lib/redemption';
  import Chip from '$lib/components/admin/chip.svelte';
  import EmptyCard from '$lib/components/admin/empty-card.svelte';
  import GuestSearch from '$lib/components/admin/guest-search.svelte';
  import Pager from '$lib/components/admin/pager.svelte';
  import SectionHeading from '$lib/components/admin/section-heading.svelte';
  import TabRail from '$lib/components/admin/tab-rail.svelte';
  import Seo from '$lib/components/seo.svelte';
  import {
    OUTLINE_BUTTON,
    TABLE_CARD,
    TABLE_CELL,
    TABLE_HEAD,
    TABLE_HEAD_ROW,
    TABLE_ROW
  } from '$lib/components/admin/styles';
  import { zonedDateFormat } from '$lib/wall-clock';
  import { Button } from '$lib/components/ui/button';
  import * as Table from '$lib/components/ui/table';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import MousePointerClickIcon from '@lucide/svelte/icons/mouse-pointer-click';
  import StoreIcon from '@lucide/svelte/icons/store';
  import type { OfferFilter } from '$lib/server/offer-list';
  import type { PageData } from './$types';

  /** Every offer this restaurant has issued, and whether its link was used. */
  let { data }: { data: PageData } = $props();

  let base = $derived(`/admin/restaurants/${data.restaurant.id}/offers`);

  /** This page under a filter and a search, defaults left off so one view has one URL. */
  function viewHref(filter: OfferFilter, query = ''): string {
    const params = new URLSearchParams();
    if (filter !== 'all') params.set('filter', filter);
    if (query) params.set('q', query);
    const search = params.toString();
    return search ? `${base}?${search}` : base;
  }

  // Dates are rendered in the restaurant's zone, not the viewer's.
  let dateFormat = $derived(
    zonedDateFormat(data.restaurant.timezone, { month: 'short', day: 'numeric', year: 'numeric' })
  );

  // The redemption filter is offered only where a guest could produce one.
  let inStore = $derived(redeemsInStore(data.restaurant.redemption));
  let filters = $derived<{ value: OfferFilter; label: string }[]>([
    { value: 'all', label: 'All' },
    { value: 'clicked', label: 'Clicked' },
    ...(inStore ? [{ value: 'redeemed' as const, label: 'Redeemed in store' }] : []),
    { value: 'unused', label: 'Not used' }
  ]);

  let clickedShare = $derived(
    data.totals.issued ? ` (${formatPercent(data.totals.clicked / data.totals.issued)})` : ''
  );
</script>

{#snippet showAll()}
  <Button href={base} variant="outline" size="cta-sm" class={OUTLINE_BUTTON}>Show all offers</Button
  >
{/snippet}

<Seo title="Offers" description="Offers this restaurant has issued." noindex />

<SectionHeading title="Offers">
  {#snippet description()}
    {formatCount(data.totals.clicked)} of {formatCount(data.totals.issued)} ordering links have been clicked{clickedShare}{inStore
      ? `, and ${formatCount(data.totals.redeemed)} redeemed in store`
      : ''}. First click wins; a second one changes nothing.{inStore
      ? ' A redemption is the guest’s own tap, made in front of staff, once.'
      : ''}
  {/snippet}
  {#snippet actions()}
    {#if data.totals.issued && !data.restaurant.isDemo}
      <Button href="{base}/export" variant="outline" size="cta-sm" class={OUTLINE_BUTTON} download>
        <DownloadIcon />
        Export CSV
      </Button>
    {/if}
  {/snippet}
</SectionHeading>

<!-- Each filter is a real link, so a filtered view is shareable and the back button works. -->
<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
  <TabRail
    label="Filter offers"
    tabs={filters.map((f) => ({
      href: viewHref(f.value, data.query),
      label: f.label,
      current: data.filter === f.value
    }))}
    class="max-w-full py-1"
  />
  <GuestSearch
    query={data.query}
    keep={data.filter === 'all' ? {} : { filter: data.filter }}
    clearHref={viewHref(data.filter)}
    on="ground"
  />
</div>

{#if data.offers.rows.length}
  <div class={TABLE_CARD}>
    <Table.Root class="min-w-[44rem]">
      <Table.Header>
        <Table.Row class={TABLE_HEAD_ROW}>
          <Table.Head class={TABLE_HEAD}>Guest</Table.Head>
          <Table.Head class={TABLE_HEAD}>Offer</Table.Head>
          <Table.Head class={TABLE_HEAD}>Issued</Table.Head>
          <Table.Head class={TABLE_HEAD}>Link</Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#each data.offers.rows as row (row.id)}
          <Table.Row class={TABLE_ROW}>
            <Table.Cell class={TABLE_CELL}>
              <div class="flex flex-col">
                <span class="font-semibold">{row.name}</span>
                <span class="text-[13px] text-muted-foreground">{row.email}</span>
              </div>
            </Table.Cell>
            <!-- `whitespace-normal`: the table primitive sets nowrap, and a description is prose. -->
            <Table.Cell class="{TABLE_CELL} whitespace-normal">
              <div class="flex max-w-sm flex-col items-start gap-1">
                {#if !row.picked && row.giftCount > 1}
                  <span class="font-semibold">{row.giftCount} gifts, none picked</span>
                  <span class="text-[13px] leading-relaxed text-muted-foreground">
                    {row.description}
                  </span>
                {:else}
                  <span>{row.description}</span>
                {/if}
                <!-- Which campaign issued it: the follow-up rules differ by type. -->
                <Chip size="sm" class="text-muted-foreground">{row.campaignName}</Chip>
              </div>
            </Table.Cell>
            <Table.Cell class="{TABLE_CELL} whitespace-nowrap text-muted-foreground">
              {dateFormat.format(row.issuedAt)}
            </Table.Cell>
            <Table.Cell class={TABLE_CELL}>
              {#if row.clickedAt || row.redeemedAt}
                <span class="flex flex-col gap-1">
                  {#if row.clickedAt}
                    <span class="flex items-center gap-1.5 whitespace-nowrap">
                      <MousePointerClickIcon class="size-3.5" aria-hidden="true" />
                      <span class="font-semibold">Clicked</span>
                      <span class="text-[13px] text-muted-foreground">
                        {dateFormat.format(row.clickedAt)}
                      </span>
                    </span>
                  {/if}
                  {#if row.redeemedAt}
                    <span class="flex items-center gap-1.5 whitespace-nowrap">
                      <StoreIcon class="size-3.5" aria-hidden="true" />
                      <span class="font-semibold">Redeemed in store</span>
                      <span class="text-[13px] text-muted-foreground">
                        {dateFormat.format(row.redeemedAt)}
                      </span>
                    </span>
                  {/if}
                </span>
              {:else}
                <span class="text-sm text-muted-foreground">Not yet</span>
              {/if}
            </Table.Cell>
          </Table.Row>
        {/each}
      </Table.Body>
    </Table.Root>
  </div>

  <div class="mt-6">
    <Pager total={data.offers.total} page={data.offers.page} perPage={data.offers.perPage} />
  </div>
{:else}
  <!-- A search is checked before the filter: "none issued yet" under a search
       for one guest would read as the restaurant having no offers at all. With
       a filter too, the guest may well exist and only the filter left nothing. -->
  <EmptyCard
    title={data.offers.total
      ? 'No offers on this page'
      : data.query
        ? data.filter === 'all'
          ? 'No guest matches that'
          : 'Nothing matches that search and filter'
        : data.filter === 'all'
          ? 'No offers issued yet'
          : 'Nothing matches that filter'}
    action={data.filter !== 'all' || data.query || data.offers.total ? showAll : undefined}
  >
    {#if data.offers.total}
      That page number is past the end of the list.
    {:else if data.query && data.filter === 'all'}
      Nobody's name, email or phone contains “{data.query}”.
    {:else if data.query}
      No offer to a guest whose name, email or phone contains “{data.query}” fits that filter.
    {:else if data.filter === 'all'}
      An offer is issued the moment a guest signs up, and again by each automation that runs.
    {:else if data.filter === 'clicked'}
      None of this restaurant's ordering links have been used.
    {:else if data.filter === 'redeemed'}
      None of this restaurant's gifts have been redeemed in store.
    {:else}
      Every gift this restaurant has issued has been used, one way or the other.
    {/if}
  </EmptyCard>
{/if}
