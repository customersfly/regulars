<script lang="ts">
  import { formatCount, formatPercent } from '$lib/format';
  import { redeemsInStore } from '$lib/redemption';
  import GuestSearch from '$lib/components/admin/guest-search.svelte';
  import Pager from '$lib/components/admin/pager.svelte';
  import SectionHeading from '$lib/components/admin/section-heading.svelte';
  import Seo from '$lib/components/seo.svelte';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import * as Empty from '$lib/components/ui/empty';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import { zonedDateFormat } from '$lib/wall-clock';
  import type { OfferFilter } from '$lib/server/admin-lists';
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

  const EMPTY: Record<OfferFilter, string> = {
    all: 'An offer is issued the moment a guest signs up, and again by each automation that runs.',
    clicked: "None of this restaurant's ordering links have been used.",
    redeemed: "None of this restaurant's gifts have been redeemed in store.",
    unused: 'Every gift this restaurant has issued has been used, one way or the other.'
  };
</script>

<Seo title="Offers" description="Offers this restaurant has issued." noindex />

<SectionHeading title="Offers">
  {#snippet description()}
    {formatCount(data.totals.clicked)} of {formatCount(data.totals.issued)} ordering links clicked{data
      .totals.issued
      ? ` (${formatPercent(data.totals.clicked / data.totals.issued)})`
      : ''}{inStore ? `, ${formatCount(data.totals.redeemed)} redeemed in store` : ''}.
  {/snippet}
  {#snippet actions()}
    {#if data.totals.issued && !data.restaurant.isDemo}
      <Button href="{base}/export" variant="cta-outline" size="cta-sm" download>
        <DownloadIcon data-icon="inline-start" />
        Export CSV
      </Button>
    {/if}
  {/snippet}
</SectionHeading>

<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
  <!-- Links, so a filtered view is shareable and Back works. -->
  <div role="group" aria-label="Show" class="flex flex-wrap gap-1.5">
    {#each filters as f (f.value)}
      <Badge
        href={viewHref(f.value, data.query)}
        variant={data.filter === f.value ? 'ink' : 'ground'}
        aria-current={data.filter === f.value ? 'true' : undefined}
      >
        {f.label}
      </Badge>
    {/each}
  </div>
  <GuestSearch
    query={data.query}
    keep={data.filter === 'all' ? {} : { filter: data.filter }}
    clearHref={viewHref(data.filter)}
  />
</div>

<Card.Root>
  {#if data.offers.rows.length}
    <Card.Content>
      <ul class="flex flex-col divide-y divide-background">
        {#each data.offers.rows as row (row.id)}
          <li class="flex flex-col gap-1 py-3.5 text-sm first:pt-0 last:pb-0">
            <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <span>
                <span class="font-semibold">{row.name}</span>
                <span class="text-[13px] break-all text-muted-foreground">{row.email}</span>
              </span>
              <span class="text-[13px]">
                {#if row.clickedAt}Clicked {dateFormat.format(row.clickedAt)}{/if}
                {#if row.clickedAt && row.redeemedAt}·{/if}
                {#if row.redeemedAt}Redeemed in store {dateFormat.format(row.redeemedAt)}{/if}
                {#if !row.clickedAt && !row.redeemedAt}
                  <span class="text-muted-foreground">Not used</span>
                {/if}
              </span>
            </div>
            <p>
              {#if !row.picked && row.giftCount > 1}
                <span class="font-semibold">{row.giftCount} gifts, none picked:</span>
              {/if}
              {row.description}
            </p>
            <p class="text-[13px] text-muted-foreground">
              {row.campaignName} · issued {dateFormat.format(row.issuedAt)}
            </p>
          </li>
        {/each}
      </ul>
    </Card.Content>
  {:else}
    <!-- The search is checked first: "none issued" under a search would read as an empty restaurant. -->
    <Empty.Root>
      <Empty.Header>
        <Empty.Title>
          {data.offers.total
            ? 'No offers on this page'
            : data.query
              ? 'No offers match that'
              : data.filter === 'all'
                ? 'No offers issued yet'
                : 'Nothing matches that filter'}
        </Empty.Title>
        <Empty.Description>
          {#if data.offers.total}
            That page number is past the end of the list.
          {:else if data.query}
            No offer {data.filter === 'all' ? '' : 'in this view '}went to a guest whose name, email
            or phone contains “{data.query}”.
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
  {/if}
</Card.Root>

<div class="mt-6">
  <Pager total={data.offers.total} page={data.offers.page} perPage={data.offers.perPage} />
</div>
