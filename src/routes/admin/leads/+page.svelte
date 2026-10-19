<script lang="ts">
  import { countOf, formatCount, formatPhone } from '#lib/format.js';
  import IndexToolbar from '#lib/components/admin/index-toolbar.svelte';
  import SectionHeading from '#lib/components/admin/section-heading.svelte';
  import Seo from '#lib/components/seo.svelte';
  import { Badge } from '#lib/components/ui/badge/index.js';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import * as Empty from '#lib/components/ui/empty/index.js';
  import * as Table from '#lib/components/ui/table/index.js';
  import InboxIcon from '@lucide/svelte/icons/inbox';
  import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  // Leads belong to no restaurant, so there is no local zone; UTC keeps SSR
  // and the browser agreeing.
  const dateFormat = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC'
  });

  const WEEK_SECONDS = 7 * 24 * 3_600;
  let thisWeek = $derived(data.leads.filter((lead) => lead.ageSeconds < WEEK_SECONDS).length);
  // `notifiedAt` is our alert mail, not anything the lead received: a null
  // means the row arrived and nobody was told.
  let unalerted = $derived(data.leads.filter((lead) => lead.notifiedAt === null).length);
</script>

<Seo title="Demo leads" description="Restaurant owners who tried the demo." noindex />

<SectionHeading title="Demo leads" level={1}>
  {#snippet description()}
    Visitors who ticked “I run a restaurant” in the demo. Kept apart from demo guest data, and never
    purged.
  {/snippet}
</SectionHeading>

{#if data.leads.length}
  <!-- The all-time count is what this page is about, so it takes the lamp. -->
  <div class="mb-5 grid grid-cols-2 gap-4 sm:max-w-md">
    <div class="rounded-3xl bg-primary p-5 text-primary-foreground">
      <p class="font-display text-4xl tabular-nums">{formatCount(data.leads.length)}</p>
      <p class="mt-1.5 text-caption">
        {data.leads.length === 1 ? 'lead' : 'leads'}, all time
      </p>
    </div>
    <Card.Root class="gap-0 p-5">
      <p class="font-display text-4xl tabular-nums">{formatCount(thisWeek)}</p>
      <p class="mt-1.5 text-caption text-muted-foreground">in the last 7 days</p>
    </Card.Root>
  </div>

  {#if unalerted > 0}
    <!-- Standing, on load: a status, not an interruption. -->
    <Alert.Root variant="destructive" role="status" class="mb-5">
      <TriangleAlertIcon />
      <Alert.Title>{countOf(unalerted, 'lead')} arrived without an alert reaching us</Alert.Title>
      <Alert.Description>
        The rows below were still captured, but nobody was told, so nothing has been followed up
        unless somebody opened this page.
      </Alert.Description>
    </Alert.Root>
  {/if}

  <IndexToolbar exportHref="/admin/leads/export" />

  <!-- Below `md` a stacked row; from `md` a table, one line per lead. -->
  <Card.Root class="gap-0 p-5 md:hidden">
    <ul class="divide-y divide-background">
      {#each data.leads as lead (lead.id)}
        <li class="flex flex-col gap-1 py-3.5 text-sm first:pt-0 last:pb-0">
          <div class="flex flex-wrap items-center gap-2">
            <p class="min-w-0 font-bold">{lead.name}</p>
            {#if lead.notifiedAt === null}{@render unsent()}{/if}
          </div>
          <a href="mailto:{lead.email}" class="break-all underline-offset-2 hover:underline">
            {lead.email}
          </a>
          {#if lead.phone}
            <a href="tel:{lead.phone}" class="tabular-nums underline-offset-2 hover:underline">
              {formatPhone(lead.phone)}
            </a>
          {/if}
          <p class="text-caption text-muted-foreground tabular-nums">{@render arrived(lead)}</p>
        </li>
      {/each}
    </ul>
  </Card.Root>

  <Card.Root class="hidden py-0 md:flex">
    <Table.Root>
      <Table.Header>
        <Table.Row>
          <Table.Head>Name</Table.Head>
          <Table.Head>Email</Table.Head>
          <Table.Head>Phone</Table.Head>
          <Table.Head>Arrived</Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {#each data.leads as lead (lead.id)}
          <Table.Row>
            <Table.Cell>
              <span class="flex items-center gap-2">
                <span class="font-semibold">{lead.name}</span>
                {#if lead.notifiedAt === null}{@render unsent()}{/if}
              </span>
            </Table.Cell>
            <Table.Cell>
              <a href="mailto:{lead.email}" class="underline-offset-2 hover:underline">
                {lead.email}
              </a>
            </Table.Cell>
            <Table.Cell>
              {#if lead.phone}
                <a href="tel:{lead.phone}" class="underline-offset-2 hover:underline">
                  {formatPhone(lead.phone)}
                </a>
              {:else}
                <span class="sr-only">None given</span>
              {/if}
            </Table.Cell>
            <Table.Cell class="text-muted-foreground">{@render arrived(lead)}</Table.Cell>
          </Table.Row>
        {/each}
      </Table.Body>
    </Table.Root>
  </Card.Root>
{:else}
  <Card.Root>
    <Empty.Root>
      <Empty.Header>
        <Empty.Media variant="icon"><InboxIcon aria-hidden="true" /></Empty.Media>
        <Empty.Title>No leads yet</Empty.Title>
        <Empty.Description>
          Anyone who ticks “I run a restaurant” in the demo lands here with their name, email and,
          if they gave one, phone number.
        </Empty.Description>
      </Empty.Header>
    </Empty.Root>
  </Card.Root>
{/if}

{#snippet unsent()}
  <Badge variant="alert" size="sm"><TriangleAlertIcon />No alert sent</Badge>
{/snippet}

<!-- "3 days ago" is what an admin triages by; the date is what they quote in a reply. -->
{#snippet arrived(lead: (typeof data.leads)[number])}
  {lead.agoLabel} ·
  <time datetime={lead.createdAt.toISOString()}>{dateFormat.format(lead.createdAt)}</time>
{/snippet}
