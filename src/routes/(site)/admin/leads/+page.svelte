<script lang="ts">
  import { page as current } from '$app/state';
  import { countOf, formatCount, formatPhone } from '#lib/format.js';
  import LocalTime from '#lib/components/admin/local-time.svelte';
  import ListToolbar from '#lib/components/admin/list-toolbar.svelte';
  import Pager from '#lib/components/admin/pager.svelte';
  import SectionHeading from '#lib/components/admin/section-heading.svelte';
  import Seo from '#lib/components/seo.svelte';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import { Badge } from '#lib/components/ui/badge/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import * as Empty from '#lib/components/ui/empty/index.js';
  import * as Table from '#lib/components/ui/table/index.js';
  import InboxIcon from '@lucide/svelte/icons/inbox';
  import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
  import { getLeads } from './leads.remote';

  let pageNumber = $derived(
    Math.max(1, Math.trunc(Number(current.url.searchParams.get('page'))) || 1),
  );
  const leads = $derived(await getLeads(pageNumber));
</script>

<Seo title="Demo leads" description="Restaurant owners who tried the demo." noindex />

<SectionHeading title="Demo leads" level={1}>
  {#snippet description()}
    Visitors who left their details under “Run a restaurant?” in the demo. Kept apart from demo
    guest data, and never purged.
  {/snippet}
</SectionHeading>

{#if leads.total}
  <!-- The all-time count is what this page is about, so it takes the lamp. -->
  <div class="mb-5 grid grid-cols-2 gap-4 sm:max-w-md">
    <div class="rounded-3xl bg-primary p-5 text-primary-foreground">
      <p class="font-display text-4xl tabular-nums">{formatCount(leads.total)}</p>
      <p class="mt-1.5 text-caption">{leads.total === 1 ? 'lead' : 'leads'}, all time</p>
    </div>
    <Card.Root class="gap-0 p-5">
      <p class="font-display text-4xl tabular-nums">{formatCount(leads.thisWeek)}</p>
      <p class="mt-1.5 text-caption text-muted-foreground">in the last 7 days</p>
    </Card.Root>
  </div>

  {#if leads.unalerted > 0}
    <Alert.Root variant="destructive" role="status" class="mb-5">
      <TriangleAlertIcon />
      <Alert.Title>
        {countOf(leads.unalerted, 'lead')} arrived without an alert reaching us
      </Alert.Title>
      <Alert.Description>
        Those rows were still captured, but nobody was told, so nothing has been followed up unless
        somebody opened this page.
      </Alert.Description>
    </Alert.Root>
  {/if}

  <ListToolbar exportHref="/admin/leads/export" />

  <Card.Root class="py-0">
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
        {#each leads.rows as lead (lead.id)}
          <Table.Row>
            <Table.Cell>
              <span class="flex items-center gap-2">
                <span class="font-semibold">{lead.name}</span>
                {#if lead.notifiedAt === null}
                  <Badge variant="alert" size="sm"><TriangleAlertIcon />No alert sent</Badge>
                {/if}
              </span>
            </Table.Cell>
            <Table.Cell>
              <a href="mailto:{lead.email}" class="underline-offset-2 hover:underline">
                {lead.email}
              </a>
            </Table.Cell>
            <Table.Cell>
              {#if lead.phone}
                <a href="tel:{lead.phone}" class="tabular-nums underline-offset-2 hover:underline">
                  {formatPhone(lead.phone)}
                </a>
              {:else}
                <span class="sr-only">None given</span>
              {/if}
            </Table.Cell>
            <Table.Cell class="text-muted-foreground tabular-nums">
              <!-- Leads belong to no restaurant, so they read in the operator's own zone. -->
              <LocalTime date={lead.createdAt} year />
            </Table.Cell>
          </Table.Row>
        {/each}
      </Table.Body>
    </Table.Root>
  </Card.Root>

  <div class="mt-6">
    <Pager total={leads.total} page={leads.page} perPage={leads.perPage} />
  </div>
{:else}
  <Card.Root>
    <Empty.Root>
      <Empty.Header>
        <Empty.Media variant="icon"><InboxIcon aria-hidden="true" /></Empty.Media>
        <Empty.Title>No leads yet</Empty.Title>
        <Empty.Description>
          Anyone who leaves their details under “Run a restaurant?” in the demo lands here with
          their name, email and, if they gave one, phone number.
        </Empty.Description>
      </Empty.Header>
    </Empty.Root>
  </Card.Root>
{/if}
