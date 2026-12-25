<script lang="ts">
  import { page } from '$app/state';
  import { countOf, formatCount, formatPhone } from '#lib/format.js';
  import LocalTime from '#lib/components/admin/local-time.svelte';
  import ListToolbar from '#lib/components/admin/list-toolbar.svelte';
  import Pager, { pageOf } from '#lib/components/admin/pager.svelte';
  import SectionHeading from '#lib/components/admin/section-heading.svelte';
  import Refusal from '#lib/components/refusal.svelte';
  import Seo from '#lib/components/seo.svelte';
  import { formIssue } from '#lib/components/admin/issues.js';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
  import { Badge } from '#lib/components/ui/badge/index.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import * as Empty from '#lib/components/ui/empty/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import * as Table from '#lib/components/ui/table/index.js';
  import InboxIcon from '@lucide/svelte/icons/inbox';
  import Trash2Icon from '@lucide/svelte/icons/trash-2';
  import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
  import { toast } from 'svelte-sonner';
  import { getLeads, removeLead } from './leads.remote';

  const leads = $derived(await getLeads(pageOf(page.url)));

  // The lead whose deletion is being confirmed. Kept after the dialog closes, so its closing
  // fade still names them.
  let deleting = $state<{ id: string; name: string } | null>(null);
  let asking = $state(false);
  let removing = $derived(removeLead.pending > 0);
</script>

<Seo title="Demo leads" description="Restaurant owners who tried the demo." noindex />

<SectionHeading title="Demo leads" level={1}>
  {#snippet description()}
    Visitors who left their details under “Run a restaurant?” in the demo. Kept apart from demo
    guest data, until you delete them.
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
{/if}

{#if leads.rows.length}
  <Card.Root class="py-0">
    <Table.Root>
      <Table.Header>
        <Table.Row>
          <Table.Head>Name</Table.Head>
          <Table.Head>Email</Table.Head>
          <Table.Head>Phone</Table.Head>
          <Table.Head>Arrived</Table.Head>
          <Table.Head><span class="sr-only">Delete</span></Table.Head>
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
                <a href="tel:{lead.phone}" class="underline-offset-2 hover:underline">
                  {formatPhone(lead.phone)}
                </a>
              {:else}
                <span class="sr-only">None given</span>
              {/if}
            </Table.Cell>
            <Table.Cell class="text-muted-foreground">
              <!-- Leads belong to no restaurant, so they read in the operator's own zone. -->
              <LocalTime date={lead.createdAt} year />
            </Table.Cell>
            <Table.Cell class="w-px py-2 pl-0 text-right">
              <Button
                variant="destructive"
                size="icon"
                aria-label="Delete {lead.name}"
                title="Delete this lead"
                onclick={() => {
                  deleting = { id: lead.id, name: lead.name };
                  asking = true;
                }}
              >
                <Trash2Icon aria-hidden="true" />
              </Button>
            </Table.Cell>
          </Table.Row>
        {/each}
      </Table.Body>
    </Table.Root>
  </Card.Root>

  <Pager total={leads.total} page={leads.page} perPage={leads.perPage} />
{:else}
  <!-- A page past the end is an empty page, not an empty list. -->
  <Card.Root>
    <Empty.Root>
      <Empty.Header>
        <Empty.Media variant="icon"><InboxIcon aria-hidden="true" /></Empty.Media>
        <Empty.Title>{leads.total ? 'No leads on this page' : 'No leads yet'}</Empty.Title>
        <Empty.Description>
          {#if leads.total}
            That page number is past the end of the list.
          {:else}
            Anyone who leaves their details under “Run a restaurant?” in the demo lands here with
            their name, email and, if they gave one, phone number.
          {/if}
        </Empty.Description>
      </Empty.Header>
      {#if leads.total}
        <Empty.Content>
          <Button href="/admin/leads" variant="cta-outline" size="cta-sm">
            Back to the first page
          </Button>
        </Empty.Content>
      {/if}
    </Empty.Root>
  </Card.Root>
{/if}

<AlertDialog.Root
  open={asking}
  onOpenChange={(open) => {
    if (open) return;
    asking = false;
    // Reopened for someone else, it asks afresh rather than repeating a refusal.
    removeLead.element?.reset();
  }}
>
  <AlertDialog.Content>
    <AlertDialog.Header>
      <AlertDialog.Title>Delete {deleting?.name}?</AlertDialog.Title>
      <AlertDialog.Description>
        This deletes the name, email and phone number {deleting?.name} left in the demo. It cannot
        be undone.
      </AlertDialog.Description>
    </AlertDialog.Header>
    <Refusal message={formIssue(removeLead)} />
    <AlertDialog.Footer>
      <AlertDialog.Cancel>Keep it</AlertDialog.Cancel>
      <!-- The content is portalled, so the submit needs a form of its own here. -->
      <form
        {...removeLead.enhance(async ({ submit }) => {
          const name = deleting?.name;
          if (!(await submit())) return;
          asking = false;
          toast.success(`${name} is deleted.`);
        })}
      >
        <input {...removeLead.fields.id.as('hidden', deleting?.id ?? '')} />
        <AlertDialog.Action type="submit" variant="destructive" disabled={removing}>
          {#if removing}<Spinner data-icon="inline-start" />{/if}
          Delete this lead
        </AlertDialog.Action>
      </form>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
