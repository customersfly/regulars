<script lang="ts">
  import { formatCount, formatPercent } from '#lib/format.js';
  import { redeemsInStore } from '#lib/redemption.js';
  import IndexToolbar from '#lib/components/admin/index-toolbar.svelte';
  import Pager from '#lib/components/admin/pager.svelte';
  import SectionHeading from '#lib/components/admin/section-heading.svelte';
  import TabRail from '#lib/components/tab-rail.svelte';
  import Seo from '#lib/components/seo.svelte';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import * as Empty from '#lib/components/ui/empty/index.js';
  import * as Table from '#lib/components/ui/table/index.js';
  import MousePointerClickIcon from '@lucide/svelte/icons/mouse-pointer-click';
  import PhoneIcon from '@lucide/svelte/icons/phone';
  import StoreIcon from '@lucide/svelte/icons/store';
  import { zonedDateFormat } from '#lib/wall-clock.js';
  import type { OfferFilter } from '#lib/server/admin-lists.js';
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
  let filterTabs = $derived<{ value: OfferFilter; label: string }[]>([
    { value: 'all', label: 'All' },
    { value: 'clicked', label: 'Clicked' },
    ...(inStore ? [{ value: 'redeemed' as const, label: 'Redeemed in store' }] : []),
    { value: 'unused', label: 'Not used' }
  ]);

  let clickedShare = $derived(
    data.totals.issued ? ` (${formatPercent(data.totals.clicked / data.totals.issued)})` : ''
  );

  const EMPTY: Record<OfferFilter, string> = {
    all: 'An offer is issued the moment a guest signs up, and again by each automation that runs.',
    clicked: 'None of this restaurant’s ordering links have been used.',
    redeemed: 'None of this restaurant’s gifts have been redeemed in store.',
    unused: 'Every gift this restaurant has issued has been used, one way or the other.'
  };
</script>

<Seo title="Offers" description="Offers this restaurant has issued." noindex />

<!-- The counts only: what a click or a redemption proves is the handbook's "What we measure". -->
<SectionHeading title="Offers">
  {#snippet description()}
    {formatCount(data.totals.clicked)} of {formatCount(data.totals.issued)} links clicked{clickedShare}{inStore
      ? ` · ${formatCount(data.totals.redeemed)} redeemed in store`
      : ''}.
  {/snippet}
</SectionHeading>

<!-- Each filter is a real link, so a filtered view is shareable and the back button works. -->
<IndexToolbar
  search={{
    query: data.query,
    keep: data.filter === 'all' ? {} : { filter: data.filter },
    clearHref: viewHref(data.filter)
  }}
  exportHref={data.totals.issued && !data.restaurant.isDemo ? `${base}/export` : null}
>
  {#snippet filters()}
    <TabRail
      label="Filter offers"
      currentAs="true"
      tabs={filterTabs.map((f) => ({
        href: viewHref(f.value, data.query),
        label: f.label,
        current: data.filter === f.value
      }))}
      class="mx-0 max-w-full px-0 py-1"
    />
  {/snippet}
</IndexToolbar>

{#if data.offers.rows.length}
  <!-- Below `md` a stacked row, not a table, as on Customers and Failed sends. -->
  <Card.Root class="p-5 lg:hidden">
    <ul class="flex flex-col divide-y divide-background">
      {#each data.offers.rows as row (row.id)}
        <li class="flex flex-col gap-1.5 py-3.5 text-sm first:pt-0 last:pb-0">
          <div class="flex flex-col">
            <span class="font-semibold">{row.name}</span>
            <span class="text-caption break-all text-muted-foreground">{row.email}</span>
          </div>
          {@render offer(row)}
          <p class="text-caption text-muted-foreground tabular-nums">
            {row.campaignName} · issued {dateFormat.format(row.issuedAt)}
          </p>
          {@render link(row)}
        </li>
      {/each}
    </ul>
  </Card.Root>

  <Card.Root class="hidden py-0 lg:flex">
    <Table.Root>
      <Table.Header>
        <Table.Row>
          <Table.Head>Guest</Table.Head>
          <Table.Head>Offer</Table.Head>
          <Table.Head>Campaign</Table.Head>
          <Table.Head>Issued</Table.Head>
          <Table.Head>Link</Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#each data.offers.rows as row (row.id)}
          <Table.Row>
            <Table.Cell class="font-semibold">{row.name}</Table.Cell>
            <!-- `whitespace-normal`: the table primitive sets nowrap, and a description is prose. -->
            <Table.Cell class="max-w-sm min-w-60 whitespace-normal">
              {@render offer(row)}
            </Table.Cell>
            <!-- Which campaign issued it: the follow-up rules differ by type. -->
            <Table.Cell class="text-muted-foreground">{row.campaignName}</Table.Cell>
            <Table.Cell class="text-muted-foreground">
              {dateFormat.format(row.issuedAt)}
            </Table.Cell>
            <Table.Cell>
              {@render link(row)}
            </Table.Cell>
          </Table.Row>
        {/each}
      </Table.Body>
    </Table.Root>
  </Card.Root>

  <div class="mt-6">
    <Pager total={data.offers.total} page={data.offers.page} perPage={data.offers.perPage} />
  </div>
{:else}
  <!-- The search is checked first: "none issued" under a search would read as an empty restaurant. -->
  <Card.Root>
    <Empty.Root>
      <Empty.Header>
        <Empty.Title>
          {data.offers.total
            ? 'No offers on this page'
            : data.query
              ? data.filter === 'all'
                ? 'No guest matches that'
                : 'Nothing matches that search and filter'
              : data.filter === 'all'
                ? 'No offers issued yet'
                : 'Nothing matches that filter'}
        </Empty.Title>
        <Empty.Description>
          {#if data.offers.total}
            That page number is past the end of the list.
          {:else if data.query && data.filter === 'all'}
            Nobody’s name, email or phone contains “{data.query}”.
          {:else if data.query}
            No offer to a guest whose name, email or phone contains “{data.query}” fits that filter.
          {:else}
            {EMPTY[data.filter]}
          {/if}
        </Empty.Description>
      </Empty.Header>
      {#if data.filter !== 'all' || data.query || data.offers.total}
        <Empty.Content>
          <Button href={base} variant="cta-outline" size="cta-sm">Show all offers</Button>
        </Empty.Content>
      {/if}
    </Empty.Root>
  </Card.Root>
{/if}

<!-- What became of the link: each door says its own date, or it has not been used. A call
     is also the first click when it came first, so that one tap is said once. -->
{#snippet link(row: (typeof data.offers.rows)[number])}
  {#if row.clickedAt || row.redeemedAt}
    <span class="flex flex-col gap-1">
      {#if row.clickedAt && !row.calledFirst}
        <span class="flex items-center gap-1.5 whitespace-nowrap">
          <MousePointerClickIcon class="size-3.5" aria-hidden="true" />
          <span class="font-semibold">Clicked</span>
          <span class="text-caption text-muted-foreground">
            {dateFormat.format(row.clickedAt)}
          </span>
        </span>
      {/if}
      {#if row.calledAt}
        <span class="flex items-center gap-1.5 whitespace-nowrap">
          <PhoneIcon class="size-3.5" aria-hidden="true" />
          <span class="font-semibold">Called to order</span>
          <span class="text-caption text-muted-foreground">
            {dateFormat.format(row.calledAt)}
          </span>
        </span>
      {/if}
      {#if row.redeemedAt}
        <span class="flex items-center gap-1.5 whitespace-nowrap">
          <StoreIcon class="size-3.5" aria-hidden="true" />
          <span class="font-semibold">Redeemed in store</span>
          <span class="text-caption text-muted-foreground">
            {dateFormat.format(row.redeemedAt)}
          </span>
        </span>
      {/if}
    </span>
  {:else}
    <span class="sr-only">Not used</span>
  {/if}
{/snippet}

<!-- The picked gift, or the choice still open: one line, the options behind a disclosure. -->
{#snippet offer(row: (typeof data.offers.rows)[number])}
  {#if !row.picked && row.giftCount > 1}
    <details class="group">
      <summary class="cursor-pointer font-semibold underline-offset-2 hover:underline">
        {row.giftCount} gifts, none picked
      </summary>
      <p class="mt-1 text-caption leading-relaxed text-muted-foreground">{row.description}</p>
    </details>
  {:else}
    <span>{row.description}</span>
  {/if}
{/snippet}
