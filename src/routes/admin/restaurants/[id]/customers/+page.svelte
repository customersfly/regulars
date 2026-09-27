<script lang="ts">
  import { DIRECT_SOURCE } from '$lib/constants';
  import { countOf, formatCount } from '$lib/format';
  import GuestSearch from '$lib/components/admin/guest-search.svelte';
  import Pager from '$lib/components/admin/pager.svelte';
  import SectionHeading from '$lib/components/admin/section-heading.svelte';
  import Seo from '$lib/components/seo.svelte';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import * as Empty from '$lib/components/ui/empty';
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

  // Which door a guest used, in words: clicked and redeemed stay apart.
  function used(guest: (typeof data.customers.rows)[number]): string {
    const doors = [
      guest.offersClicked ? `${formatCount(guest.offersClicked)} online` : '',
      guest.offersRedeemed ? `${formatCount(guest.offersRedeemed)} in store` : ''
    ].filter(Boolean);
    const offers = countOf(guest.offersIssued, 'offer');
    return doors.length ? `Used ${doors.join(', ')} of ${offers}` : `${offers}, none used`;
  }
</script>

<Seo title="Customers" description="Guests who joined this restaurant's VIP list." noindex />

<SectionHeading title="Customers">
  {#snippet description()}
    {#if data.query}
      {formatCount(data.customers.total)}
      {data.customers.total === 1 ? 'guest matches' : 'guests match'} “{data.query}”.
    {:else}
      {countOf(data.customers.total, 'guest')} on the VIP list, newest first.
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

<div class="mb-4">
  <GuestSearch query={data.query} clearHref={base} />
</div>

<Card.Root>
  {#if data.customers.rows.length}
    <Card.Content>
      <ul class="flex flex-col divide-y divide-background">
        {#each data.customers.rows as guest (guest.id)}
          {@const born = birthday(guest)}
          <li class="flex flex-col gap-1 py-3.5 text-sm first:pt-0 last:pb-0">
            <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <span class="font-semibold">{guest.name}</span>
              <span class="text-[13px] text-muted-foreground">{used(guest)}</span>
            </div>
            <!-- Each channel says its own state: they opt out apart. -->
            <p class="flex flex-wrap gap-x-2">
              <a href="mailto:{guest.email}" class="break-all underline underline-offset-2">
                {guest.email}
              </a>
              {#if guest.emailOptedOutAt}
                <span class="text-muted-foreground">email opted out</span>
              {/if}
            </p>
            <p class="flex flex-wrap gap-x-2 text-muted-foreground">
              <span class="font-mono text-[13px]">{guest.phone}</span>
              {#if guest.smsOptedOutAt}
                <span>texts stopped</span>
              {:else if !guest.smsConsentAt}
                <span>no text consent</span>
              {/if}
            </p>
            <p class="text-[13px] text-muted-foreground">
              Joined {dateFormat.format(guest.createdAt)} via {guest.partnerName ??
                DIRECT_SOURCE}{born ? ` · birthday ${born}` : ''}
            </p>
          </li>
        {/each}
      </ul>
    </Card.Content>
  {:else}
    <!-- A page past the end is an empty page, not an empty restaurant. -->
    <Empty.Root>
      <Empty.Header>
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
          <Button href={base} variant="cta-outline" size="cta-sm">
            {data.query ? 'Show every guest' : 'Back to the first page'}
          </Button>
        </Empty.Content>
      {/if}
    </Empty.Root>
  {/if}
</Card.Root>

<div class="mt-6">
  <Pager total={data.customers.total} page={data.customers.page} perPage={data.customers.perPage} />
</div>
