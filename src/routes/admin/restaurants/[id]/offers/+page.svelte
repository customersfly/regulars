<script lang="ts">
  import { formatCount } from '$lib/format';
  import { redeemsInStore } from '$lib/redemption';
  import { rail } from '$lib/actions/rail';
  import Chip from '$lib/components/admin/chip.svelte';
  import GuestSearch from '$lib/components/admin/guest-search.svelte';
  import Pager from '$lib/components/admin/pager.svelte';
  import SectionHeading from '$lib/components/admin/section-heading.svelte';
  import Seo from '$lib/components/seo.svelte';
  import { OUTLINE_BUTTON } from '$lib/components/admin/styles';
  import { zonedDateFormat } from '$lib/wall-clock';
  import { Button } from '$lib/components/ui/button';
  import * as Table from '$lib/components/ui/table';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import MousePointerClickIcon from '@lucide/svelte/icons/mouse-pointer-click';
  import StoreIcon from '@lucide/svelte/icons/store';
  import { cn } from '$lib/utils';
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

  let rate = $derived(
    data.totals.issued ? Math.round((data.totals.clicked / data.totals.issued) * 100) : null
  );
</script>

<Seo title="Offers" description="Offers this restaurant has issued." noindex />

<SectionHeading title="Offers">
  {#snippet description()}
    {formatCount(data.totals.clicked)} of {formatCount(data.totals.issued)} ordering links have been clicked{rate ===
    null
      ? ''
      : ` (${rate}%)`}{inStore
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
  <!-- The scroller carries the fade: a mask fades everything its element paints. -->
  <nav
    use:rail
    class="-mx-4 max-w-full overflow-x-auto rail-fade px-4 py-1"
    aria-label="Filter offers"
  >
    <div class="inline-flex gap-1 rounded-3xl bg-card p-1 shadow-hard">
      {#each filters as f (f.value)}
        {@const current = data.filter === f.value}
        <a
          href={viewHref(f.value, data.query)}
          class={cn(
            'rounded-lg px-4 py-2.5 text-[15px] whitespace-nowrap',
            current ? 'bg-foreground font-bold text-background' : 'font-medium'
          )}
          aria-current={current ? 'page' : undefined}
        >
          {f.label}
        </a>
      {/each}
    </div>
  </nav>
  <GuestSearch
    query={data.query}
    keep={data.filter === 'all' ? {} : { filter: data.filter }}
    clearHref={viewHref(data.filter)}
    on="ground"
  />
</div>

{#if data.offers.rows.length}
  <div class="overflow-x-auto rounded-3xl bg-card shadow-hard">
    <Table.Root class="min-w-[44rem]">
      <Table.Header>
        <Table.Row class="border-b-2 border-background hover:bg-transparent">
          <Table.Head class="h-auto px-4 py-3.5 text-xs font-bold text-muted-foreground">
            Guest
          </Table.Head>
          <Table.Head class="h-auto px-4 py-3.5 text-xs font-bold text-muted-foreground">
            Offer
          </Table.Head>
          <Table.Head class="h-auto px-4 py-3.5 text-xs font-bold text-muted-foreground">
            Issued
          </Table.Head>
          <Table.Head class="h-auto px-4 py-3.5 text-xs font-bold text-muted-foreground">
            Link
          </Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#each data.offers.rows as row (row.id)}
          <Table.Row class="border-background last:border-0 hover:bg-accent">
            <Table.Cell class="px-4 py-3.5 align-top">
              <div class="flex flex-col">
                <span class="font-semibold">{row.name}</span>
                <span class="text-[13px] text-muted-foreground">{row.email}</span>
              </div>
            </Table.Cell>
            <!-- `whitespace-normal`: the table primitive sets nowrap, and a description is prose. -->
            <Table.Cell class="px-4 py-3.5 align-top whitespace-normal">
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
            <Table.Cell class="px-4 py-3.5 align-top whitespace-nowrap text-muted-foreground">
              {dateFormat.format(row.issuedAt)}
            </Table.Cell>
            <Table.Cell class="px-4 py-3.5 align-top">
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
  <div class="rounded-3xl bg-card p-8 text-center shadow-hard">
    <h3 class="text-xl font-bold">
      {#if data.offers.total}
        No offers on this page
      {:else if data.filter === 'all'}
        No offers issued yet
      {:else}
        Nothing matches that filter
      {/if}
    </h3>
    <p class="mx-auto mt-2 max-w-prose text-[15px] leading-relaxed text-muted-foreground">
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
    </p>
    {#if data.filter !== 'all' || data.offers.total}
      <div class="mt-5 flex justify-center">
        <Button href={base} variant="outline" size="cta-sm" class={OUTLINE_BUTTON}>
          Show all offers
        </Button>
      </div>
    {/if}
  </div>
{/if}
