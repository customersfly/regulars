<script lang="ts">
  import Chip from '$lib/components/admin/chip.svelte';
  import GuestSearch from '$lib/components/admin/guest-search.svelte';
  import Pager from '$lib/components/admin/pager.svelte';
  import SectionHeading from '$lib/components/admin/section-heading.svelte';
  import Seo from '$lib/components/seo.svelte';
  import { OUTLINE_BUTTON } from '$lib/components/admin/styles';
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
          {guest.partnerName ?? 'Table card / direct'}{birthday(
            guest.birthdayMonth,
            guest.birthdayDay
          )
            ? ` · birthday ${birthday(guest.birthdayMonth, guest.birthdayDay)}`
            : ''}
        </p>
      </li>
    {/each}
  </ul>

  <!-- `overflow-x-auto`, not `hidden`: between `md` and a wide desk the last
       column has to stay reachable rather than be clipped by the card. -->
  <div class="hidden overflow-x-auto rounded-3xl bg-card shadow-hard md:block">
    <Table.Root>
      <Table.Header>
        <Table.Row class="border-b-2 border-background hover:bg-transparent">
          <Table.Head class="h-auto px-4 py-3.5 text-xs font-bold text-muted-foreground">
            Guest
          </Table.Head>
          <Table.Head class="h-auto px-4 py-3.5 text-xs font-bold text-muted-foreground">
            Reachable on
          </Table.Head>
          <Table.Head class="h-auto px-4 py-3.5 text-xs font-bold text-muted-foreground">
            Birthday
          </Table.Head>
          <Table.Head class="h-auto px-4 py-3.5 text-xs font-bold text-muted-foreground">
            Joined
          </Table.Head>
          <Table.Head class="h-auto px-4 py-3.5 text-xs font-bold text-muted-foreground">
            Joined via
          </Table.Head>
          <Table.Head class="h-auto px-4 py-3.5 text-right text-xs font-bold text-muted-foreground">
            Gifts used
          </Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#each data.customers.rows as guest (guest.id)}
          <Table.Row class="border-background last:border-0 hover:bg-accent">
            <Table.Cell class="px-4 py-3.5 align-top">
              <div class="flex items-center gap-2.5">
                <span
                  class="flex size-8 shrink-0 items-center justify-center rounded-full bg-background font-display text-sm uppercase"
                  aria-hidden="true"
                >
                  {guest.name.trim().charAt(0)}
                </span>
                <span class="font-semibold">{guest.name}</span>
              </div>
            </Table.Cell>
            <Table.Cell class="px-4 py-3.5 align-top">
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
            <Table.Cell class="px-4 py-3.5 align-top whitespace-nowrap">
              {#if birthday(guest.birthdayMonth, guest.birthdayDay)}
                <span class="flex items-center gap-1.5 text-muted-foreground">
                  <CakeIcon class="size-3.5" aria-hidden="true" />
                  {birthday(guest.birthdayMonth, guest.birthdayDay)}
                </span>
              {:else}
                <span class="text-muted-foreground">None</span>
              {/if}
            </Table.Cell>
            <Table.Cell class="px-4 py-3.5 align-top whitespace-nowrap text-muted-foreground">
              {dateFormat.format(guest.createdAt)}
            </Table.Cell>
            <!-- The partner code they scanned, or the restaurant's own tables. -->
            <Table.Cell class="px-4 py-3.5 align-top whitespace-nowrap">
              {#if guest.partnerName}
                {guest.partnerName}
              {:else}
                <span class="text-muted-foreground">Table card / direct</span>
              {/if}
            </Table.Cell>
            <Table.Cell class="px-4 py-3.5 text-right align-top text-sm whitespace-nowrap">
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
  <div class="rounded-3xl bg-card p-8 text-center shadow-hard">
    <h3 class="text-xl font-bold">
      {data.customers.total
        ? 'No guests on this page'
        : data.query
          ? 'No guest matches that'
          : 'No guests yet'}
    </h3>
    <p class="mx-auto mt-2 max-w-prose text-[15px] leading-relaxed text-muted-foreground">
      {#if data.customers.total}
        That page number is past the end of the list.
      {:else if data.query}
        Nobody's name, email or phone contains “{data.query}”.
      {:else}
        Guests appear here as they scan the table card and sign up.
      {/if}
    </p>
    {#if data.customers.total || data.query}
      <div class="mt-5 flex justify-center">
        <Button href={base} variant="outline" size="cta-sm" class={OUTLINE_BUTTON}>
          {data.query ? 'Clear the search' : 'Back to the first page'}
        </Button>
      </div>
    {/if}
  </div>
{/if}
