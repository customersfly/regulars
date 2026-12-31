<script lang="ts">
  import { page } from '$app/state';
  import { formatCount, formatPercent } from '#lib/format.js';
  import { redeemsInStore } from '#lib/redemption.js';
  import { zonedDateFormat } from '#lib/wall-clock.js';
  import ListToolbar from '#lib/components/admin/list-toolbar.svelte';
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
  import type { OfferFilter } from '#lib/server/admin-lists.js';
  import { getOffers } from './offers.remote';

  const FILTERS: readonly OfferFilter[] = ['all', 'clicked', 'redeemed', 'unused'];

  let id = $derived(page.params.id!);
  let params = $derived(page.url.searchParams);
  let query = $derived(params.get('q')?.trim() ?? '');
  let filter = $derived<OfferFilter>(FILTERS.find((f) => f === params.get('filter')) ?? 'all');
  let pageNumber = $derived(Math.max(1, Math.trunc(Number(params.get('page'))) || 1));
  const data = $derived(await getOffers({ id, q: query, page: pageNumber, filter }));
  let list = $derived(data.offers);
  let totals = $derived(data.totals);

  let base = $derived(`/admin/restaurants/${id}/offers`);

  /** This page under a filter and a search, defaults left off so one view has one URL. */
  function viewHref(f: OfferFilter, q = ''): string {
    const next = new URLSearchParams();
    if (f !== 'all') next.set('filter', f);
    if (q) next.set('q', q);
    return next.size ? `${base}?${next}` : base;
  }

  let date = $derived(
    zonedDateFormat(data.timezone, { month: 'short', day: 'numeric', year: 'numeric' }),
  );

  // The redemption filter is offered only where a guest could produce one.
  let inStore = $derived(redeemsInStore(data.redemption));
  let filterTabs = $derived<{ value: OfferFilter; label: string }[]>([
    { value: 'all', label: 'All' },
    { value: 'clicked', label: 'Clicked' },
    ...(inStore ? [{ value: 'redeemed' as const, label: 'Redeemed in store' }] : []),
    { value: 'unused', label: 'Not used' },
  ]);

  let clickedShare = $derived(
    totals.issued ? ` (${formatPercent(totals.clicked / totals.issued)})` : '',
  );

  // With nothing issued yet, that is why any filter is empty.
  let emptyFilter = $derived<OfferFilter>(totals.issued ? filter : 'all');
  const EMPTY: Record<OfferFilter, string> = {
    all: 'An offer is issued the moment a guest signs up, and again by each automation that runs.',
    clicked: 'None of this restaurant’s offer links have been used.',
    redeemed: 'None of this restaurant’s gifts have been redeemed in store.',
    unused: 'Every gift this restaurant has issued has been used, one way or the other.',
  };

  type Row = (typeof list.rows)[number];
  // A call also writes the click; when it came first, that one tap is said once.
  const calledFirst = (row: Row) =>
    row.calledAt !== null &&
    row.clickedAt !== null &&
    row.calledAt.getTime() === row.clickedAt.getTime();
</script>

<Seo title="Offers" description="Offers this restaurant has issued." noindex />

<SectionHeading title="Offers">
  {#snippet description()}
    {formatCount(totals.clicked)} of {formatCount(totals.issued)} links clicked{
      clickedShare
    }{inStore ? ` · ${formatCount(totals.redeemed)} redeemed in store` : ''}.
  {/snippet}
</SectionHeading>

<!-- Each filter is a real link, so a filtered view is shareable and the back button works. -->
<ListToolbar
  search={{ query, keep: filter === 'all' ? {} : { filter }, clearHref: viewHref(filter) }}
  exportHref={totals.issued && !data.isDemo ? `${base}/export` : null}
>
  {#snippet filters()}
    <TabRail
      label="Filter offers"
      currentAs="true"
      tabs={filterTabs.map((f) => ({
        href: viewHref(f.value, query),
        label: f.label,
        current: filter === f.value,
      }))}
      class="mx-0 max-w-full px-0 py-1"
    />
  {/snippet}
</ListToolbar>

{#if list.rows.length}
  <Card.Root class="py-0">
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
        {#each list.rows as row (row.id)}
          <Table.Row>
            <Table.Cell>
              <span class="flex flex-col">
                <span class="font-semibold">{row.name}</span>
                <span class="text-caption text-muted-foreground">{row.email}</span>
              </span>
            </Table.Cell>
            <!-- `whitespace-normal`: the table primitive sets nowrap, and a description is prose. -->
            <Table.Cell class="max-w-sm min-w-60 whitespace-normal">
              {#if !row.picked && row.giftCount > 1}
                <details>
                  <summary class="cursor-pointer font-semibold underline-offset-2 hover:underline">
                    {row.giftCount} gifts, none picked
                  </summary>
                  <p class="mt-1 text-caption leading-relaxed text-muted-foreground">{row.gifts}</p>
                </details>
              {:else}
                {row.gifts}
              {/if}
            </Table.Cell>
            <Table.Cell class="text-muted-foreground">{row.campaignName}</Table.Cell>
            <Table.Cell class="text-muted-foreground tabular-nums">
              {date.format(row.issuedAt)}
            </Table.Cell>
            <Table.Cell>
              {#if row.clickedAt || row.redeemedAt}
                <span class="flex flex-col gap-1">
                  {#if row.clickedAt && !calledFirst(row)}
                    {@render door(MousePointerClickIcon, 'Clicked', row.clickedAt)}
                  {/if}
                  {#if row.calledAt}
                    {@render door(PhoneIcon, 'Called to order', row.calledAt)}
                  {/if}
                  {#if row.redeemedAt}
                    {@render door(StoreIcon, 'Redeemed in store', row.redeemedAt)}
                  {/if}
                </span>
              {:else}
                <span class="sr-only">Not used</span>
              {/if}
            </Table.Cell>
          </Table.Row>
        {/each}
      </Table.Body>
    </Table.Root>
  </Card.Root>

  <div class="mt-6">
    <Pager total={list.total} page={list.page} perPage={list.perPage} />
  </div>
{:else}
  <!-- The search is checked first: "none issued" under a search would read as an empty restaurant. -->
  <Card.Root>
    <Empty.Root>
      <Empty.Header>
        <Empty.Title>
          {list.total
            ? 'No offers on this page'
            : query
              ? filter === 'all'
                ? 'No guest matches that'
                : 'Nothing matches that search and filter'
              : emptyFilter === 'all'
                ? 'No offers issued yet'
                : 'Nothing matches that filter'}
        </Empty.Title>
        <Empty.Description>
          {#if list.total}
            That page number is past the end of the list.
          {:else if query}
            No offer went to a guest whose name, email or phone contains “{query}”{filter === 'all'
              ? ''
              : ' and fits that filter'}.
          {:else}
            {EMPTY[emptyFilter]}
          {/if}
        </Empty.Description>
      </Empty.Header>
      {#if filter !== 'all' || query || list.total}
        <Empty.Content>
          <Button href={base} variant="cta-outline" size="cta-sm">Show all offers</Button>
        </Empty.Content>
      {/if}
    </Empty.Root>
  </Card.Root>
{/if}

{#snippet door(Icon: typeof StoreIcon, label: string, at: Date)}
  <span class="flex items-center gap-1.5 whitespace-nowrap">
    <Icon class="size-3.5" aria-hidden="true" />
    <span class="font-semibold">{label}</span>
    <span class="text-caption text-muted-foreground tabular-nums">{date.format(at)}</span>
  </span>
{/snippet}
