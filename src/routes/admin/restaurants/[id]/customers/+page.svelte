<script lang="ts">
  import { DIRECT_SOURCE } from '$lib/constants';
  import { countOf, formatCount } from '$lib/format';
  import { monogramLetter } from '$lib/monogram';
  import GuestSearch from '$lib/components/admin/guest-search.svelte';
  import Pager from '$lib/components/admin/pager.svelte';
  import SectionHeading from '$lib/components/admin/section-heading.svelte';
  import Seo from '$lib/components/seo.svelte';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import * as Empty from '$lib/components/ui/empty';
  import * as Table from '$lib/components/ui/table';
  import BanIcon from '@lucide/svelte/icons/ban';
  import CakeIcon from '@lucide/svelte/icons/cake';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import { zonedDateFormat } from '$lib/wall-clock';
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

<!-- Which door a guest used, in words. Clicked and redeemed stay apart; a sum would hide the door. -->
{#snippet used(guest: (typeof data.customers.rows)[number])}
  {#if guest.offersClicked === 0 && guest.offersRedeemed === 0}
    <span class="text-muted-foreground">
      Not used{guest.offersIssued ? '' : ' · no offers yet'}
    </span>
  {:else}
    <span class="flex flex-col">
      {#if guest.offersClicked}
        <span><span class="font-semibold tabular-nums">{guest.offersClicked}</span> online</span>
      {/if}
      {#if guest.offersRedeemed}
        <span>
          <span class="font-semibold tabular-nums">{guest.offersRedeemed}</span> in store
        </span>
      {/if}
    </span>
  {/if}
  <span class="block text-caption text-muted-foreground">
    of {countOf(guest.offersIssued, 'offer')}
  </span>
{/snippet}

<Seo title="Customers" description="Guests who joined this restaurant's VIP list." noindex />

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
  {#snippet actions()}
    {#if data.customers.total && !data.restaurant.isDemo}
      <Button href="{base}/export" variant="cta-outline" size="cta-sm" download>
        <DownloadIcon data-icon="inline-start" />
        Export CSV
      </Button>
    {/if}
  {/snippet}
</SectionHeading>

<Card.Root class="mb-4 p-4">
  <GuestSearch query={data.query} clearHref={base} />
</Card.Root>

{#if data.customers.rows.length}
  <!-- Below `md` a stacked row, not a table: the nowrap cells dropped columns off the right edge. -->
  <Card.Root class="p-5 md:hidden">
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
              <a href="mailto:{guest.email}" class="break-all underline underline-offset-2">
                {guest.email}
              </a>
              {#if guest.emailOptedOutAt}
                <span class="text-caption text-muted-foreground">email opted out</span>
              {/if}
            </span>
            <span class="flex flex-wrap items-center gap-2 text-muted-foreground">
              <span class="font-mono text-caption">{guest.phone}</span>
              {#if guest.smsOptedOutAt}
                <span class="text-caption">texts stopped</span>
              {:else if !guest.smsConsentAt}
                <span class="text-caption">no text consent</span>
              {/if}
            </span>
          </div>
          <p class="text-caption text-muted-foreground">
            Joined {dateFormat.format(guest.createdAt)} ·
            {guest.partnerName ?? DIRECT_SOURCE}{born ? ` · birthday ${born}` : ''}
          </p>
        </li>
      {/each}
    </ul>
  </Card.Root>

  <!-- The table scrolls inside its card between `md` and a wide desk, so the
       last column stays reachable rather than clipped. -->
  <Card.Root class="hidden py-0 md:flex">
    <Table.Root>
      <Table.Header>
        <Table.Row>
          <Table.Head>Guest</Table.Head>
          <Table.Head>Reachable on</Table.Head>
          <Table.Head>Birthday</Table.Head>
          <Table.Head>Joined</Table.Head>
          <Table.Head>Joined via</Table.Head>
          <Table.Head class="text-right">Gifts used</Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#each data.customers.rows as guest (guest.id)}
          {@const born = birthday(guest)}
          <Table.Row>
            <Table.Cell>
              <div class="flex items-center gap-2.5">
                <span
                  class="flex size-8 shrink-0 items-center justify-center rounded-full bg-background font-display text-sm"
                  aria-hidden="true"
                >
                  {monogramLetter(guest.name)}
                </span>
                <span class="font-semibold">{guest.name}</span>
              </div>
            </Table.Cell>
            <Table.Cell>
              <!-- Each channel says its own state, because they opt out apart. -->
              <div class="flex flex-col gap-1">
                <span class="flex items-center gap-2">
                  <a href="mailto:{guest.email}" class="underline underline-offset-2">
                    {guest.email}
                  </a>
                  {#if guest.emailOptedOutAt}
                    <Badge size="sm" variant="off"><BanIcon />Opted out</Badge>
                  {/if}
                </span>
                <span class="flex items-center gap-2 text-sm text-muted-foreground">
                  <span class="font-mono text-caption">{guest.phone}</span>
                  {#if guest.smsOptedOutAt}
                    <Badge size="sm" variant="off"><BanIcon />Stopped</Badge>
                  {:else if !guest.smsConsentAt}
                    <span class="text-caption">no text consent</span>
                  {/if}
                </span>
              </div>
            </Table.Cell>
            <Table.Cell>
              {#if born}
                <span class="flex items-center gap-1.5 text-muted-foreground">
                  <CakeIcon class="size-3.5" aria-hidden="true" />
                  {born}
                </span>
              {:else}
                <span class="text-muted-foreground">None</span>
              {/if}
            </Table.Cell>
            <Table.Cell class="text-muted-foreground">
              {dateFormat.format(guest.createdAt)}
            </Table.Cell>
            <!-- The partner code they scanned, or the restaurant's own tables. -->
            <Table.Cell>
              {#if guest.partnerName}
                {guest.partnerName}
              {:else}
                <span class="text-muted-foreground">{DIRECT_SOURCE}</span>
              {/if}
            </Table.Cell>
            <Table.Cell class="text-right text-sm">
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
        <Empty.Title class="text-xl font-bold">
          {data.customers.total
            ? 'No guests on this page'
            : data.query
              ? 'No guest matches that'
              : 'No guests yet'}
        </Empty.Title>
        <Empty.Description class="text-small">
          {#if data.customers.total}
            That page number is past the end of the list.
          {:else if data.query}
            Nobody's name, email or phone contains “{data.query}”.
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
