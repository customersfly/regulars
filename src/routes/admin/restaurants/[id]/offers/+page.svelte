<script lang="ts">
  import BackLink from '$lib/components/admin/back-link.svelte';
  import Pager from '$lib/components/admin/pager.svelte';
  import Seo from '$lib/components/seo.svelte';
  import { zonedDateFormat } from '$lib/wall-clock';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import * as Table from '$lib/components/ui/table';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import type { OfferFilter } from '$lib/server/offer-list';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  let base = $derived(`/admin/restaurants/${data.restaurant.id}/offers`);

  // Dates belong to the restaurant, not to whoever is looking at them, so every
  // one here is rendered in its zone — the same rule the guest-facing pages use.
  let dateFormat = $derived(
    zonedDateFormat(data.restaurant.timezone, { month: 'short', day: 'numeric', year: 'numeric' })
  );

  const FILTERS: { value: OfferFilter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'clicked', label: 'Clicked' },
    { value: 'unclicked', label: 'Not clicked' }
  ];
</script>

<Seo title="Offers" description="Offers this restaurant has issued." noindex />

<div class="flex flex-col gap-6">
  <BackLink href="/admin/restaurants/{data.restaurant.id}" label={data.restaurant.name} />

  <Card.Root>
    <Card.Header class="flex-row items-start justify-between gap-4">
      <div>
        <Card.Title>Offers</Card.Title>
        <Card.Description>
          {data.totals.clicked.toLocaleString()} of {data.totals.issued.toLocaleString()} ordering
          links clicked.
        </Card.Description>
      </div>
      {#if data.totals.issued && !data.restaurant.isDemo}
        <Button href="{base}/export" variant="outline" size="sm" download>
          <DownloadIcon />
          CSV
        </Button>
      {/if}
    </Card.Header>
    <Card.Content class="flex flex-col gap-6">
      <div class="flex flex-wrap gap-2">
        {#each FILTERS as f (f.value)}
          <Button
            href={f.value === 'all' ? base : `${base}?filter=${f.value}`}
            variant={data.filter === f.value ? 'secondary' : 'ghost'}
            size="sm"
          >
            {f.label}
          </Button>
        {/each}
      </div>

      <div class="overflow-x-auto">
        <Table.Root>
          <Table.Header>
            <Table.Row>
              <Table.Head>Guest</Table.Head>
              <Table.Head>Offer</Table.Head>
              <Table.Head>Issued</Table.Head>
              <Table.Head>Clicked</Table.Head>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {#each data.offers.rows as row (row.id)}
              <Table.Row>
                <Table.Cell>
                  <div class="flex flex-col">
                    <span class="font-medium">{row.name}</span>
                    <span class="text-xs text-muted-foreground">{row.email}</span>
                  </div>
                </Table.Cell>
                <Table.Cell>
                  <div class="flex flex-col">
                    <span>{row.description}</span>
                    <span class="text-xs text-muted-foreground">{row.campaignName}</span>
                  </div>
                </Table.Cell>
                <Table.Cell>{dateFormat.format(row.issuedAt)}</Table.Cell>
                <Table.Cell>
                  {#if row.clickedAt}
                    <div class="flex items-center gap-2">
                      <Badge class="rounded-full">Clicked</Badge>
                      <span class="text-xs text-muted-foreground">
                        {dateFormat.format(row.clickedAt)}
                      </span>
                    </div>
                  {:else}
                    <Badge variant="outline" class="rounded-full">Not yet</Badge>
                  {/if}
                </Table.Cell>
              </Table.Row>
            {:else}
              <Table.Row>
                <Table.Cell colspan={4} class="text-center text-muted-foreground">
                  {data.offers.total ? 'No offers on this page.' : 'No offers here.'}
                </Table.Cell>
              </Table.Row>
            {/each}
          </Table.Body>
        </Table.Root>
      </div>

      <Pager total={data.offers.total} page={data.offers.page} perPage={data.offers.perPage} />
    </Card.Content>
  </Card.Root>
</div>
