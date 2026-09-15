<script lang="ts">
  import GuestSearch from '$lib/components/admin/guest-search.svelte';
  import Pager from '$lib/components/admin/pager.svelte';
  import SectionHeading from '$lib/components/admin/section-heading.svelte';
  import Seo from '$lib/components/seo.svelte';
  import { zonedDateFormat } from '$lib/wall-clock';
  import { Button } from '$lib/components/ui/button';
  import * as Empty from '$lib/components/ui/empty';
  import * as Table from '$lib/components/ui/table';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import MousePointerClickIcon from '@lucide/svelte/icons/mouse-pointer-click';
  import StoreIcon from '@lucide/svelte/icons/store';
  import TicketIcon from '@lucide/svelte/icons/ticket';
  import { cn } from '$lib/utils';
  import type { OfferFilter } from '$lib/server/offer-list';
  import type { PageData } from './$types';

  /**
   * Every offer this restaurant has issued, and whether its link was used.
   *
   * An offer is a tracked ordering link, so the page has exactly one verdict
   * per row and the filter is that verdict — which is why the filter is a
   * segmented control here rather than three loose buttons: the three options
   * partition the same list, and a control that looks like three separate
   * actions is one an admin reads as three.
   */
  let { data }: { data: PageData } = $props();

  let base = $derived(`/admin/restaurants/${data.restaurant.id}/offers`);

  // Dates belong to the restaurant, not to whoever is looking at them, so every
  // one here is rendered in its zone — the same rule the guest-facing pages use.
  let dateFormat = $derived(
    zonedDateFormat(data.restaurant.timezone, { month: 'short', day: 'numeric', year: 'numeric' })
  );

  // The redemption filter is offered only where a guest could produce one; an
  // online-only restaurant's list would show an empty chip forever.
  let inStore = $derived(data.redemption === 'in-store' || data.redemption === 'both');
  let filters = $derived<{ value: OfferFilter; label: string }[]>([
    { value: 'all', label: 'All' },
    { value: 'clicked', label: 'Clicked' },
    ...(inStore ? [{ value: 'redeemed' as const, label: 'Redeemed in store' }] : []),
    { value: 'unused', label: 'Not used' }
  ]);

  const number = new Intl.NumberFormat('en-US');
  // Guarded rather than left to divide by zero: a restaurant with no offers is
  // the ordinary state of a new one, and "NaN%" is a worse answer than none.
  let rate = $derived(
    data.totals.issued ? Math.round((data.totals.clicked / data.totals.issued) * 100) : null
  );
</script>

<Seo title="Offers" description="Offers this restaurant has issued." noindex />

<SectionHeading title="Offers">
  {#snippet description()}
    {number.format(data.totals.clicked)} of {number.format(data.totals.issued)} ordering links have been
    clicked{rate === null ? '' : ` (${rate}%)`}{inStore
      ? `, and ${number.format(data.totals.redeemed)} redeemed in store`
      : ''}. First click wins; a second one changes nothing.{inStore
      ? ' A redemption is the guest’s own tap, made in front of staff, once.'
      : ''}
  {/snippet}
  {#snippet actions()}
    {#if data.totals.issued && !data.restaurant.isDemo}
      <Button href="{base}/export" variant="outline" size="sm" download>
        <DownloadIcon />
        Export CSV
      </Button>
    {/if}
  {/snippet}
</SectionHeading>

<!-- A segmented track, matching the rails above it: three views of one list,
     drawn as one control. Each is a real link, so a filtered view is
     shareable and the back button works. -->
<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
<!-- The segment scrolls rather than wraps on a phone: four options in two rows
     read as two controls. -->
<div class="max-w-full overflow-x-auto">
<div class="inline-flex gap-1 rounded-full border bg-card p-1">
  {#each filters as f (f.value)}
    {@const current = data.filter === f.value}
    <a
      href={`${base}?${new URLSearchParams({ ...(f.value === 'all' ? {} : { filter: f.value }), ...(data.query ? { q: data.query } : {}) })}`.replace(/\?$/, '')}
      class={cn(
        'rounded-full px-3.5 py-1.5 text-sm font-medium whitespace-nowrap transition-colors',
        current
          ? 'bg-foreground text-background shadow-sm'
          : 'text-muted-foreground hover:bg-muted hover:text-foreground'
      )}
      aria-current={current ? 'page' : undefined}
    >
      {f.label}
    </a>
  {/each}
</div>
</div>
<GuestSearch
  query={data.query}
  keep={data.filter === 'all' ? {} : { filter: data.filter }}
  clearHref={data.filter === 'all' ? base : `${base}?filter=${data.filter}`}
/>
</div>

{#if data.offers.rows.length}
  <!-- Scrolls rather than clips: a narrow screen keeps every column reachable. -->
  <div class="overflow-x-auto rounded-xl border bg-card">
    <Table.Root class="min-w-[44rem]">
      <Table.Header>
        <Table.Row class="bg-muted/40 hover:bg-muted/40">
          <Table.Head class="text-[11px] tracking-wide text-muted-foreground uppercase">
            Guest
          </Table.Head>
          <Table.Head class="text-[11px] tracking-wide text-muted-foreground uppercase">
            Offer
          </Table.Head>
          <Table.Head class="text-[11px] tracking-wide text-muted-foreground uppercase">
            Issued
          </Table.Head>
          <Table.Head class="text-[11px] tracking-wide text-muted-foreground uppercase">
            Link
          </Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#each data.offers.rows as row (row.id)}
          <Table.Row class="last:border-0">
            <Table.Cell class="py-3">
              <div class="flex flex-col">
                <span class="font-medium">{row.name}</span>
                <span class="text-xs text-muted-foreground">{row.email}</span>
              </div>
            </Table.Cell>
            <!-- `whitespace-normal`: the table primitive sets nowrap on every
                 cell, and a gift description is prose — left on one line it
                 ran across the Issued and Link columns. -->
            <Table.Cell class="py-3 whitespace-normal">
              <div class="flex max-w-sm flex-col">
                {#if !row.picked && row.giftCount > 1}
                  <span class="font-medium">{row.giftCount} gifts, none picked</span>
                  <span class="text-xs leading-relaxed text-muted-foreground">
                    {row.description}
                  </span>
                {:else}
                  <span>{row.description}</span>
                {/if}
                <!-- Which campaign issued it, since the follow-up rules differ
                     by type — a broadcast offer gets no reminder at all. -->
                <span
                  class="mt-0.5 w-fit rounded-full bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground"
                >
                  {row.campaignName}
                </span>
              </div>
            </Table.Cell>
            <Table.Cell class="py-3 whitespace-nowrap text-muted-foreground">
              {dateFormat.format(row.issuedAt)}
            </Table.Cell>
            <Table.Cell class="py-3">
              {#if row.clickedAt || row.redeemedAt}
                <span class="flex flex-col gap-1">
                  {#if row.clickedAt}
                    <span class="flex items-center gap-1.5 whitespace-nowrap">
                      <MousePointerClickIcon class="size-3.5 text-primary-ink" aria-hidden="true" />
                      <span class="font-medium">Clicked</span>
                      <span class="text-xs text-muted-foreground">
                        {dateFormat.format(row.clickedAt)}
                      </span>
                    </span>
                  {/if}
                  {#if row.redeemedAt}
                    <span class="flex items-center gap-1.5 whitespace-nowrap">
                      <StoreIcon class="size-3.5 text-primary-ink" aria-hidden="true" />
                      <span class="font-medium">Redeemed in store</span>
                      <span class="text-xs text-muted-foreground">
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
  <Empty.Root class="border">
    <Empty.Header>
      <Empty.Media variant="icon">
        <TicketIcon />
      </Empty.Media>
      <Empty.Title>
        {#if data.offers.total}
          No offers on this page
        {:else if data.filter === 'all'}
          No offers issued yet
        {:else}
          Nothing matches that filter
        {/if}
      </Empty.Title>
      <Empty.Description>
        {#if data.offers.total}
          That page number is past the end of the list.
        {:else if data.filter === 'all'}
          An offer is issued the moment a guest signs up, and again by each automation that runs.
        {:else if data.filter === 'clicked'}
          None of this restaurant's ordering links have been used.
        {:else if data.filter === 'redeemed'}
          None of this restaurant's gifts have been redeemed in store.
        {:else}
          Every gift this restaurant has issued has been used, one way or the other.
        {/if}
      </Empty.Description>
    </Empty.Header>
    {#if data.filter !== 'all' || data.offers.total}
      <Empty.Content>
        <Button href={base} variant="outline" size="sm">Show all offers</Button>
      </Empty.Content>
    {/if}
  </Empty.Root>
{/if}
