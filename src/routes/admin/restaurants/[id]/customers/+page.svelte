<script lang="ts">
  import BackLink from '$lib/components/admin/back-link.svelte';
  import Pager from '$lib/components/admin/pager.svelte';
  import Seo from '$lib/components/seo.svelte';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import * as Table from '$lib/components/ui/table';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import { safeZone } from '$lib/wall-clock';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  // Pinned to the restaurant's zone so SSR and the viewer's browser agree on
  // which day a guest joined.
  let dateFormat = $derived(
    new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: safeZone(data.restaurant.timezone)
    })
  );
  const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

  function birthday(month: number | null, day: number | null): string | null {
    if (month === null || day === null) return null;
    // Any non-leap year works — the label never shows one.
    return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(
      new Date(2001, month - 1, day)
    );
  }
</script>

<Seo title="Customers" description="Guests who joined this restaurant's VIP list." noindex />

<div class="flex flex-col gap-6">
  <BackLink href="/admin/restaurants/{data.restaurant.id}" label={data.restaurant.name} />

  <Card.Root>
    <Card.Header class="flex-row items-start justify-between gap-4">
      <div>
        <Card.Title>Customers</Card.Title>
        <Card.Description>
          {data.customers.total.toLocaleString()}
          {data.customers.total === 1 ? 'guest has' : 'guests have'} joined the VIP list.
        </Card.Description>
      </div>
      {#if data.customers.total && !data.restaurant.isDemo}
        <Button
          href="/admin/restaurants/{data.restaurant.id}/customers/export"
          variant="outline"
          size="sm"
          download
        >
          <DownloadIcon />
          CSV
        </Button>
      {/if}
    </Card.Header>
    <Card.Content class="flex flex-col gap-6">
      <div class="overflow-x-auto">
        <Table.Root>
          <Table.Header>
            <Table.Row>
              <Table.Head>Name</Table.Head>
              <Table.Head>Contact</Table.Head>
              <Table.Head>Birthday</Table.Head>
              <Table.Head>Joined</Table.Head>
              <Table.Head class="text-right">Offers</Table.Head>
              <Table.Head class="text-right">Recorded</Table.Head>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {#each data.customers.rows as guest (guest.id)}
              <Table.Row>
                <Table.Cell class="font-medium">{guest.firstName}</Table.Cell>
                <Table.Cell>
                  <div class="flex flex-col gap-1">
                    <span class="flex items-center gap-2">
                      <a href="mailto:{guest.email}" class="underline underline-offset-2">
                        {guest.email}
                      </a>
                      {#if guest.emailOptedOutAt}
                        <Badge variant="secondary" class="rounded-full">Opted out</Badge>
                      {/if}
                    </span>
                    <span class="flex items-center gap-2 text-sm text-muted-foreground">
                      {guest.phone}
                      {#if guest.smsOptedOutAt}
                        <Badge variant="secondary" class="rounded-full">Stopped</Badge>
                      {:else if !guest.smsConsentAt}
                        <span class="text-xs">no SMS consent</span>
                      {/if}
                    </span>
                  </div>
                </Table.Cell>
                <Table.Cell>
                  {birthday(guest.birthdayMonth, guest.birthdayDay) ?? '—'}
                </Table.Cell>
                <Table.Cell>{dateFormat.format(guest.createdAt)}</Table.Cell>
                <Table.Cell class="text-right tabular-nums">
                  {guest.offersRedeemed} / {guest.offersIssued}
                </Table.Cell>
                <Table.Cell class="text-right tabular-nums">
                  {guest.recordedCents ? money.format(guest.recordedCents / 100) : '—'}
                </Table.Cell>
              </Table.Row>
            {:else}
              <Table.Row>
                <Table.Cell colspan={6} class="text-center text-muted-foreground">
                  <!-- An out-of-range ?page= is an empty page, not an empty
                       restaurant, and saying otherwise reads as data loss. -->
                  {data.customers.total ? 'No guests on this page.' : 'No guests yet.'}
                </Table.Cell>
              </Table.Row>
            {/each}
          </Table.Body>
        </Table.Root>
      </div>

      <Pager
        total={data.customers.total}
        page={data.customers.page}
        perPage={data.customers.perPage}
      />
    </Card.Content>
  </Card.Root>
</div>
