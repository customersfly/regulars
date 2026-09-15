<script lang="ts">
  import GuestSearch from '$lib/components/admin/guest-search.svelte';
  import Pager from '$lib/components/admin/pager.svelte';
  import SectionHeading from '$lib/components/admin/section-heading.svelte';
  import Seo from '$lib/components/seo.svelte';
  import { Button } from '$lib/components/ui/button';
  import * as Empty from '$lib/components/ui/empty';
  import * as Table from '$lib/components/ui/table';
  import BanIcon from '@lucide/svelte/icons/ban';
  import CakeIcon from '@lucide/svelte/icons/cake';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import UsersIcon from '@lucide/svelte/icons/users';
  import { zonedDateFormat } from '$lib/wall-clock';
  import type { PageData } from './$types';

  /**
   * One restaurant's guests.
   *
   * The columns are what an admin is here to check rather than what the table
   * happens to hold: who they are, whether we can still reach them on each
   * channel, whether they have ever used a gift — clicked, or redeemed in
   * store — and which partner code, if any, brought them in. The consent state is the
   * reason this page exists at all — a guest who opted out is one the sends
   * page will never explain, because nothing was ever attempted for them.
   */
  let { data }: { data: PageData } = $props();

  // Pinned to the restaurant's zone so SSR and the viewer's browser agree on
  // which day a guest joined.
  let dateFormat = $derived(
    zonedDateFormat(data.restaurant.timezone, { month: 'short', day: 'numeric', year: 'numeric' })
  );
  function birthday(month: number | null, day: number | null): string | null {
    if (month === null || day === null) return null;
    // Any non-leap year works — the label never shows one.
    return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(
      new Date(2001, month - 1, day)
    );
  }

  const number = new Intl.NumberFormat('en-US');
  let base = $derived(`/admin/restaurants/${data.restaurant.id}/customers`);
</script>

<!--
  Which door a guest used, in words. It was "0 · 0 / 1" with the key in a
  hover title, which a phone never shows and a screen reader reads as three
  numbers. Clicked and redeemed stay apart, because an admin reading this list
  is asking which door a guest takes and a sum would hide it.
-->
{#snippet used(guest: (typeof data.customers.rows)[number])}
  {#if guest.offersClicked === 0 && guest.offersRedeemed === 0}
    <span class="text-muted-foreground">
      Not used{guest.offersIssued ? '' : ' · no offers yet'}
    </span>
  {:else}
    <span class="flex flex-col">
      {#if guest.offersClicked}
        <span><span class="font-medium tabular-nums">{guest.offersClicked}</span> online</span>
      {/if}
      {#if guest.offersRedeemed}
        <span>
          <span class="font-medium tabular-nums">{guest.offersRedeemed}</span> in store
        </span>
      {/if}
    </span>
  {/if}
  <span class="block text-xs text-muted-foreground">
    of {guest.offersIssued}
    {guest.offersIssued === 1 ? 'offer' : 'offers'}
  </span>
{/snippet}

<Seo title="Customers" description="Guests who joined this restaurant's VIP list." noindex />

<SectionHeading title="Customers">
  {#snippet description()}
    {#if data.query}
      {number.format(data.customers.total)}
      {data.customers.total === 1 ? 'guest matches' : 'guests match'} “{data.query}”.
    {:else}
      {number.format(data.customers.total)}
      {data.customers.total === 1 ? 'guest has' : 'guests have'} joined the VIP list, newest first.
    {/if}
  {/snippet}
  {#snippet actions()}
    {#if data.customers.total && !data.restaurant.isDemo}
      <Button
        href="/admin/restaurants/{data.restaurant.id}/customers/export"
        variant="outline"
        size="sm"
        download
      >
        <DownloadIcon />
        Export CSV
      </Button>
    {/if}
  {/snippet}
</SectionHeading>

<div class="mb-4">
  <GuestSearch query={data.query} clearHref={base} />
</div>

{#if data.customers.rows.length}
  <!-- Below `md` a guest is a stacked row, not a table: the cells are nowrap,
       and a narrow table silently dropped Birthday, Joined and Used off the
       right edge. -->
  <ul class="flex flex-col divide-y rounded-xl border bg-card md:hidden">
    {#each data.customers.rows as guest (guest.id)}
      <li class="flex flex-col gap-2 px-4 py-3">
        <div class="flex items-start justify-between gap-3">
          <span class="min-w-0 font-medium">{guest.name}</span>
          <span class="shrink-0 text-right text-sm">{@render used(guest)}</span>
        </div>
        <div class="flex flex-col gap-1 text-sm">
          <span class="flex flex-wrap items-center gap-2">
            <a href="mailto:{guest.email}" class="break-all underline underline-offset-2">
              {guest.email}
            </a>
            {#if guest.emailOptedOutAt}
              <span class="text-xs text-muted-foreground">email opted out</span>
            {/if}
          </span>
          <span class="flex flex-wrap items-center gap-2 text-muted-foreground">
            <span class="font-mono text-xs">{guest.phone}</span>
            {#if guest.smsOptedOutAt}
              <span class="text-xs">texts stopped</span>
            {:else if !guest.smsConsentAt}
              <span class="text-xs">no SMS consent</span>
            {/if}
          </span>
        </div>
        <p class="text-xs text-muted-foreground">
          Joined {dateFormat.format(guest.createdAt)} ·
          {guest.partnerName ?? 'Table card / direct'}{birthday(guest.birthdayMonth, guest.birthdayDay)
            ? ` · birthday ${birthday(guest.birthdayMonth, guest.birthdayDay)}`
            : ''}
        </p>
      </li>
    {/each}
  </ul>

  <div class="hidden overflow-x-auto rounded-xl border bg-card md:block">
    <Table.Root>
      <Table.Header>
        <Table.Row class="bg-muted/40 hover:bg-muted/40">
          <Table.Head class="text-[11px] tracking-wide text-muted-foreground uppercase">
            Guest
          </Table.Head>
          <Table.Head class="text-[11px] tracking-wide text-muted-foreground uppercase">
            Reachable on
          </Table.Head>
          <Table.Head class="text-[11px] tracking-wide text-muted-foreground uppercase">
            Birthday
          </Table.Head>
          <Table.Head class="text-[11px] tracking-wide text-muted-foreground uppercase">
            Joined
          </Table.Head>
          <Table.Head class="text-[11px] tracking-wide text-muted-foreground uppercase">
            Joined via
          </Table.Head>
          <Table.Head class="text-right text-[11px] tracking-wide text-muted-foreground uppercase">
            Gifts used
          </Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#each data.customers.rows as guest (guest.id)}
          <Table.Row class="last:border-0">
            <Table.Cell class="py-3">
              <div class="flex items-center gap-2.5">
                <!-- Decoration: the name beside it is the content. It is here
                     because a page of twenty-five addresses is a page with no
                     shape, and an initial is the cheapest thing that gives a
                     row somewhere for the eye to land. -->
                <span
                  class="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/12 text-xs font-semibold text-primary-ink uppercase"
                  aria-hidden="true"
                >
                  {guest.name.trim().charAt(0)}
                </span>
                <span class="font-medium">{guest.name}</span>
              </div>
            </Table.Cell>
            <Table.Cell class="py-3">
              <!-- Each channel says its own state, because they fail apart:
                   an emailable guest who stopped texts is a guest the welcome
                   still reaches and the reminder text does not. -->
              <div class="flex flex-col gap-1">
                <span class="flex items-center gap-2">
                  <a href="mailto:{guest.email}" class="underline underline-offset-2">
                    {guest.email}
                  </a>
                  {#if guest.emailOptedOutAt}
                    <span
                      class="flex items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground"
                    >
                      <BanIcon class="size-3" />
                      Opted out
                    </span>
                  {/if}
                </span>
                <span class="flex items-center gap-2 text-sm text-muted-foreground">
                  <span class="font-mono text-xs">{guest.phone}</span>
                  {#if guest.smsOptedOutAt}
                    <span
                      class="flex items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-medium"
                    >
                      <BanIcon class="size-3" />
                      Stopped
                    </span>
                  {:else if !guest.smsConsentAt}
                    <span class="text-[11px]">no SMS consent</span>
                  {/if}
                </span>
              </div>
            </Table.Cell>
            <Table.Cell class="py-3 whitespace-nowrap">
              {#if birthday(guest.birthdayMonth, guest.birthdayDay)}
                <span class="flex items-center gap-1.5 text-muted-foreground">
                  <CakeIcon class="size-3.5" aria-hidden="true" />
                  {birthday(guest.birthdayMonth, guest.birthdayDay)}
                </span>
              {:else}
                <span class="text-muted-foreground">—</span>
              {/if}
            </Table.Cell>
            <Table.Cell class="py-3 whitespace-nowrap text-muted-foreground">
              {dateFormat.format(guest.createdAt)}
            </Table.Cell>
            <!-- The partner code they scanned, or the restaurant's own tables
                 (decisions.md §53). -->
            <Table.Cell class="py-3 whitespace-nowrap">
              {#if guest.partnerName}
                {guest.partnerName}
              {:else}
                <span class="text-muted-foreground">Table card / direct</span>
              {/if}
            </Table.Cell>
            <Table.Cell class="py-3 text-right text-sm whitespace-nowrap">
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
  <Empty.Root class="border">
    <Empty.Header>
      <Empty.Media variant="icon">
        <UsersIcon />
      </Empty.Media>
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
          Nobody's name, email or phone contains “{data.query}”.
        {:else}
          Guests appear here as they scan the table card and sign up.
        {/if}
      </Empty.Description>
    </Empty.Header>
    {#if data.customers.total || data.query}
      <Empty.Content>
        <Button href={base} variant="outline" size="sm">
          {data.query ? 'Clear the search' : 'Back to the first page'}
        </Button>
      </Empty.Content>
    {/if}
  </Empty.Root>
{/if}
