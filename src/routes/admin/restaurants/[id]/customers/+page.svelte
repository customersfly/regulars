<script lang="ts">
  import { DIRECT_SOURCE } from '#lib/constants.js';
  import { formatCount, formatPhone } from '#lib/format.js';
  import IndexToolbar from '#lib/components/admin/index-toolbar.svelte';
  import Pager from '#lib/components/admin/pager.svelte';
  import SectionHeading from '#lib/components/admin/section-heading.svelte';
  import Seo from '#lib/components/seo.svelte';
  import { Badge } from '#lib/components/ui/badge/index.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import * as Empty from '#lib/components/ui/empty/index.js';
  import * as Table from '#lib/components/ui/table/index.js';
  import BanIcon from '@lucide/svelte/icons/ban';
  import CakeIcon from '@lucide/svelte/icons/cake';
  import UsersIcon from '@lucide/svelte/icons/users';
  import { zonedDateFormat } from '#lib/wall-clock.js';
  import type { PageData } from './$types';

  // One restaurant's guests, with the consent state of each channel: a guest
  // who opted out is one the failed sends will never explain.
  let { data }: { data: PageData } = $props();

  let base = $derived(`/admin/restaurants/${data.restaurant.id}/customers`);

  // The restaurant's zone, so SSR and the browser agree on which day a guest joined.
  let dateFormat = $derived(
    zonedDateFormat(data.restaurant.timezone, { month: 'short', day: 'numeric', year: 'numeric' })
  );

  const BIRTHDAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
  function birthday(guest: { birthdayMonth: number | null; birthdayDay: number | null }) {
    if (guest.birthdayMonth === null || guest.birthdayDay === null) return null;
    // A leap year, or 29 February would roll over; the label never shows the year.
    return BIRTHDAY.format(new Date(2000, guest.birthdayMonth - 1, guest.birthdayDay));
  }
</script>

<!-- Which door a guest used, in words. Clicked and redeemed stay apart; a sum
     would hide the door. Nothing used is a blank cell, said only to a screen reader. -->
{#snippet used(guest: (typeof data.customers.rows)[number])}
  {@const parts = [
    guest.offersClicked ? `${guest.offersClicked} online` : '',
    guest.offersRedeemed ? `${guest.offersRedeemed} in store` : ''
  ].filter(Boolean)}
  {#if parts.length}{parts.join(' · ')}{:else}<span class="sr-only">None used</span>{/if}
{/snippet}

<Seo title="Customers" description="Guests who joined this restaurant’s VIP list." noindex />

<SectionHeading title="Customers">
  {#snippet description()}
    {#if data.query}
      {formatCount(data.customers.total)}
      {data.customers.total === 1 ? 'guest matches' : 'guests match'} “{data.query}”.
    {:else}
      {formatCount(data.customers.total)}
      {data.customers.total === 1 ? 'guest has' : 'guests have'} joined the VIP list, newest first.
    {/if}
  {/snippet}
</SectionHeading>

<IndexToolbar
  search={{ query: data.query, clearHref: base }}
  exportHref={data.customers.total && !data.restaurant.isDemo ? `${base}/export` : null}
/>

{#if data.customers.rows.length}
  <!-- Below `md` a stacked row, not a table: the nowrap cells dropped columns off the right edge. -->
  <Card.Root class="p-5 lg:hidden">
    <ul class="flex flex-col divide-y divide-background">
      {#each data.customers.rows as guest (guest.id)}
        {@const born = birthday(guest)}
        <li class="flex flex-col gap-2 py-3.5 first:pt-0 last:pb-0">
          <div class="flex items-start justify-between gap-3">
            <span class="min-w-0 font-semibold">{guest.name}</span>
            <span class="shrink-0 text-right text-sm">{@render used(guest)}</span>
          </div>
          <!-- Each channel says its own state: they opt out apart. -->
          <div class="flex flex-col gap-1 text-sm">
            <span class="flex flex-wrap items-center gap-2">
              <a href="mailto:{guest.email}" class="break-all underline-offset-2 hover:underline">
                {guest.email}
              </a>
              {#if guest.emailOptedOutAt}
                <Badge size="sm" variant="off"><BanIcon />Opted out</Badge>
              {/if}
            </span>
            <span class="flex flex-wrap items-center gap-2 text-muted-foreground tabular-nums">
              {formatPhone(guest.phone)}
              {#if guest.smsOptedOutAt}
                <Badge size="sm" variant="off"><BanIcon />Stopped</Badge>
              {:else if !guest.smsConsentAt}
                <span class="text-caption">no text consent</span>
              {/if}
            </span>
          </div>
          <p class="text-caption text-muted-foreground tabular-nums">
            Joined {dateFormat.format(guest.createdAt)} ·
            {guest.partnerName ?? DIRECT_SOURCE}{born ? ` · birthday ${born}` : ''}
          </p>
        </li>
      {/each}
    </ul>
  </Card.Root>

  <!-- One line per guest. The table scrolls inside its card between `md` and a
       wide desk, so the last column stays reachable rather than clipped. -->
  <Card.Root class="hidden py-0 lg:flex">
    <Table.Root>
      <Table.Header>
        <Table.Row>
          <Table.Head>Guest</Table.Head>
          <Table.Head>Email</Table.Head>
          <Table.Head>Phone</Table.Head>
          <Table.Head>Joined</Table.Head>
          <Table.Head>Partner</Table.Head>
          <Table.Head class="text-right">Gifts used</Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#each data.customers.rows as guest (guest.id)}
          {@const born = birthday(guest)}
          <Table.Row>
            <!-- The birthday rides on the name: most guests have none, so it earns no column. -->
            <Table.Cell>
              <span class="flex items-center gap-2">
                <span class="font-semibold">{guest.name}</span>
                {#if born}
                  <span class="flex items-center gap-1 text-caption text-muted-foreground">
                    <CakeIcon class="size-3.5" aria-hidden="true" />
                    <span class="sr-only">Birthday</span>
                    {born}
                  </span>
                {/if}
              </span>
            </Table.Cell>
            <!-- Each channel says its own state, because they opt out apart. -->
            <Table.Cell>
              <span class="flex items-center gap-2">
                <a href="mailto:{guest.email}" class="underline-offset-2 hover:underline">
                  {guest.email}
                </a>
                {#if guest.emailOptedOutAt}
                  <Badge size="sm" variant="off"><BanIcon />Opted out</Badge>
                {/if}
              </span>
            </Table.Cell>
            <Table.Cell>
              <span class="flex items-center gap-2">
                {formatPhone(guest.phone)}
                {#if guest.smsOptedOutAt}
                  <Badge size="sm" variant="off"><BanIcon />Stopped</Badge>
                {:else if !guest.smsConsentAt}
                  <Badge size="sm" variant="off">No text consent</Badge>
                {/if}
              </span>
            </Table.Cell>
            <Table.Cell class="text-muted-foreground">
              {dateFormat.format(guest.createdAt)}
            </Table.Cell>
            <!-- The partner code they scanned; blank for the restaurant's own tables. -->
            <Table.Cell>
              {#if guest.partnerName}{guest.partnerName}{:else}<span class="sr-only"
                  >{DIRECT_SOURCE}</span
                >{/if}
            </Table.Cell>
            <Table.Cell class="text-right">
              {@render used(guest)}
            </Table.Cell>
          </Table.Row>
        {/each}
      </Table.Body>
    </Table.Root>
  </Card.Root>

  <div class="mt-6">
    <Pager
      total={data.customers.total}
      page={data.customers.page}
      perPage={data.customers.perPage}
    />
  </div>
{:else}
  <!-- A page past the end is an empty page, not an empty restaurant. -->
  <Card.Root>
    <Empty.Root>
      <Empty.Header>
        <Empty.Media variant="icon"><UsersIcon aria-hidden="true" /></Empty.Media>
        <Empty.Title>
          {data.customers.total
            ? 'No guests on this page'
            : data.query
              ? 'No guest matches that'
              : 'No guests yet'}
        </Empty.Title>
        <Empty.Description>
          {#if data.customers.total}
            That page number is past the end of the list.
          {:else if data.query}
            Nobody’s name, email or phone contains “{data.query}”.
          {:else}
            Guests appear here as they scan the table card and sign up.
          {/if}
        </Empty.Description>
      </Empty.Header>
      {#if data.customers.total || data.query}
        <Empty.Content>
          <Button href={base} variant="cta-outline" size="cta-sm">
            {data.query ? 'Clear the search' : 'Back to the first page'}
          </Button>
        </Empty.Content>
      {/if}
    </Empty.Root>
  </Card.Root>
{/if}
