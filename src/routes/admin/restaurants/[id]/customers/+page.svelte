<script lang="ts">
  import { DIRECT_SOURCE } from '$lib/constants';
  import { countOf, formatCount } from '$lib/format';
  import { monogramLetter } from '$lib/monogram';
  import Chip from '$lib/components/admin/chip.svelte';
  import EmptyCard from '$lib/components/admin/empty-card.svelte';
  import GuestSearch from '$lib/components/admin/guest-search.svelte';
  import Pager from '$lib/components/admin/pager.svelte';
  import SectionHeading from '$lib/components/admin/section-heading.svelte';
  import Seo from '$lib/components/seo.svelte';
  import {
    OUTLINE_BUTTON,
    TABLE_CARD,
    TABLE_CELL,
    TABLE_HEAD,
    TABLE_HEAD_ROW,
    TABLE_ROW
  } from '$lib/components/admin/styles';
  import { Button } from '$lib/components/ui/button';
  import * as Table from '$lib/components/ui/table';
  import BanIcon from '@lucide/svelte/icons/ban';
  import CakeIcon from '@lucide/svelte/icons/cake';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import { zonedDateFormat } from '$lib/wall-clock';
  import type { PageData } from './$types';

  // One restaurant's guests. The consent state is why the page exists: a guest
  // who opted out is one the sends page will never explain.
  let { data }: { data: PageData } = $props();

  // The restaurant's zone, so SSR and the browser agree on which day a guest joined.
  let dateFormat = $derived(
    zonedDateFormat(data.restaurant.timezone, { month: 'short', day: 'numeric', year: 'numeric' })
  );

  const BIRTHDAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
  function birthday(guest: { birthdayMonth: number | null; birthdayDay: number | null }) {
    if (guest.birthdayMonth === null || guest.birthdayDay === null) return null;
    // A leap year, or 29 February would roll over to 1 March; the label never shows the year.
    return BIRTHDAY.format(new Date(2000, guest.birthdayMonth - 1, guest.birthdayDay));
  }

  let base = $derived(`/admin/restaurants/${data.restaurant.id}/customers`);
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
  <span class="block text-[13px] text-muted-foreground">
    of {countOf(guest.offersIssued, 'offer')}
  </span>
{/snippet}

{#snippet backToList()}
  <Button href={base} variant="outline" size="cta-sm" class={OUTLINE_BUTTON}>
    {data.query ? 'Clear the search' : 'Back to the first page'}
  </Button>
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
      <Button
        href="/admin/restaurants/{data.restaurant.id}/customers/export"
        variant="outline"
        size="cta-sm"
        class={OUTLINE_BUTTON}
        download
      >
        <DownloadIcon />
        Export CSV
      </Button>
    {/if}
  {/snippet}
</SectionHeading>

<div class="mb-4 rounded-3xl bg-card p-4 shadow-hard">
  <GuestSearch query={data.query} clearHref={base} />
</div>

{#if data.customers.rows.length}
  <!-- Below `md` a stacked row, not a table: the nowrap cells dropped columns off the right edge. -->
  <ul
    class="flex flex-col divide-y divide-background rounded-3xl bg-card p-5 shadow-hard md:hidden"
  >
    {#each data.customers.rows as guest (guest.id)}
      {@const born = birthday(guest)}
      <li class="flex flex-col gap-2 py-3.5 first:pt-0 last:pb-0">
        <div class="flex items-start justify-between gap-3">
          <span class="min-w-0 font-semibold">{guest.name}</span>
          <span class="shrink-0 text-right text-sm">{@render used(guest)}</span>
        </div>
        <div class="flex flex-col gap-1 text-sm">
          <span class="flex flex-wrap items-center gap-2">
            <a href="mailto:{guest.email}" class="break-all underline underline-offset-2">
              {guest.email}
            </a>
            {#if guest.emailOptedOutAt}
              <span class="text-[13px] text-muted-foreground">email opted out</span>
            {/if}
          </span>
          <span class="flex flex-wrap items-center gap-2 text-muted-foreground">
            <span class="font-mono text-[13px]">{guest.phone}</span>
            {#if guest.smsOptedOutAt}
              <span class="text-[13px]">texts stopped</span>
            {:else if !guest.smsConsentAt}
              <span class="text-[13px]">no SMS consent</span>
            {/if}
          </span>
        </div>
        <p class="text-[13px] text-muted-foreground">
          Joined {dateFormat.format(guest.createdAt)} ·
          {guest.partnerName ?? DIRECT_SOURCE}{born ? ` · birthday ${born}` : ''}
        </p>
      </li>
    {/each}
  </ul>

  <!-- `overflow-x-auto`, not `hidden`: between `md` and a wide desk the last
       column has to stay reachable rather than be clipped by the card. -->
  <div class="{TABLE_CARD} hidden md:block">
    <Table.Root>
      <Table.Header>
        <Table.Row class={TABLE_HEAD_ROW}>
          <Table.Head class={TABLE_HEAD}>Guest</Table.Head>
          <Table.Head class={TABLE_HEAD}>Reachable on</Table.Head>
          <Table.Head class={TABLE_HEAD}>Birthday</Table.Head>
          <Table.Head class={TABLE_HEAD}>Joined</Table.Head>
          <Table.Head class={TABLE_HEAD}>Joined via</Table.Head>
          <Table.Head class="{TABLE_HEAD} text-right">Gifts used</Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#each data.customers.rows as guest (guest.id)}
          {@const born = birthday(guest)}
          <Table.Row class={TABLE_ROW}>
            <Table.Cell class={TABLE_CELL}>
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
            <Table.Cell class={TABLE_CELL}>
              <!-- Each channel says its own state, because they opt out apart. -->
              <div class="flex flex-col gap-1">
                <span class="flex items-center gap-2">
                  <a href="mailto:{guest.email}" class="underline underline-offset-2">
                    {guest.email}
                  </a>
                  {#if guest.emailOptedOutAt}
                    <Chip size="sm" class="text-muted-foreground">
                      <BanIcon class="size-3" aria-hidden="true" />
                      Opted out
                    </Chip>
                  {/if}
                </span>
                <span class="flex items-center gap-2 text-sm text-muted-foreground">
                  <span class="font-mono text-[13px]">{guest.phone}</span>
                  {#if guest.smsOptedOutAt}
                    <Chip size="sm" class="text-muted-foreground">
                      <BanIcon class="size-3" aria-hidden="true" />
                      Stopped
                    </Chip>
                  {:else if !guest.smsConsentAt}
                    <span class="text-[13px]">no SMS consent</span>
                  {/if}
                </span>
              </div>
            </Table.Cell>
            <Table.Cell class="{TABLE_CELL} whitespace-nowrap">
              {#if born}
                <span class="flex items-center gap-1.5 text-muted-foreground">
                  <CakeIcon class="size-3.5" aria-hidden="true" />
                  {born}
                </span>
              {:else}
                <span class="text-muted-foreground">None</span>
              {/if}
            </Table.Cell>
            <Table.Cell class="{TABLE_CELL} whitespace-nowrap text-muted-foreground">
              {dateFormat.format(guest.createdAt)}
            </Table.Cell>
            <!-- The partner code they scanned, or the restaurant's own tables. -->
            <Table.Cell class="{TABLE_CELL} whitespace-nowrap">
              {#if guest.partnerName}
                {guest.partnerName}
              {:else}
                <span class="text-muted-foreground">{DIRECT_SOURCE}</span>
              {/if}
            </Table.Cell>
            <Table.Cell class="{TABLE_CELL} text-right text-sm whitespace-nowrap">
              {@render used(guest)}
            </Table.Cell>
          </Table.Row>
        {/each}
      </Table.Body>
    </Table.Root>
  </div>

  <div class="mt-6">
    <Pager
      total={data.customers.total}
      page={data.customers.page}
      perPage={data.customers.perPage}
    />
  </div>
{:else}
  <!-- An out-of-range ?page= is an empty page, not an empty restaurant, and
       saying otherwise reads as data loss. -->
  <EmptyCard
    title={data.customers.total
      ? 'No guests on this page'
      : data.query
        ? 'No guest matches that'
        : 'No guests yet'}
    action={data.customers.total || data.query ? backToList : undefined}
  >
    {#if data.customers.total}
      That page number is past the end of the list.
    {:else if data.query}
      Nobody's name, email or phone contains “{data.query}”.
    {:else}
      Guests appear here as they scan the table card and sign up.
    {/if}
  </EmptyCard>
{/if}
