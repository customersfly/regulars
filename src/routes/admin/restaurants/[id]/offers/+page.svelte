<script lang="ts">
  import { enhance } from '$app/forms';
  import BackLink from '$lib/components/admin/back-link.svelte';
  import Pager from '$lib/components/admin/pager.svelte';
  import Seo from '$lib/components/seo.svelte';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Alert from '$lib/components/ui/alert';
  import * as Card from '$lib/components/ui/card';
  import * as Dialog from '$lib/components/ui/dialog';
  import * as Field from '$lib/components/ui/field';
  import * as Table from '$lib/components/ui/table';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import type { OfferFilter, OfferRow } from '$lib/server/redemptions';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let submitting = $state(false);
  let editing = $state<OfferRow | null>(null);
  let message = $derived(form && 'message' in form ? form.message : null);

  let base = $derived(`/admin/restaurants/${data.restaurant.id}/offers`);

  // Dates belong to the restaurant, not to whoever is looking at them, so every
  // one here is rendered in its zone — the same rule the guest-facing pages use.
  let dateFormat = $derived(
    new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: data.restaurant.timezone
    })
  );
  const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

  const FILTERS: { value: OfferFilter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'redeemed', label: 'Redeemed' },
    { value: 'unredeemed', label: 'Live' },
    { value: 'expired', label: 'Expired' }
  ];

  function status(row: OfferRow): 'redeemed' | 'expired' | 'valid' {
    if (row.redeemedAt) return 'redeemed';
    return row.expiresAt <= new Date() ? 'expired' : 'valid';
  }

  function track() {
    submitting = true;
    return async ({
      update,
      result
    }: {
      update: (opts?: { reset?: boolean }) => Promise<void>;
      result: { type: string };
    }) => {
      submitting = false;
      // Keep the dialog open on failure so the message is next to the control
      // that produced it.
      if (result.type === 'success') editing = null;
      await update({ reset: false });
    };
  }
</script>

<Seo title="Offers" description="Offers this restaurant has issued." noindex />

<div class="flex flex-col gap-6">
  <BackLink href="/admin/restaurants/{data.restaurant.id}" label={data.restaurant.name} />

  {#if message && !editing}
    <Alert.Root variant="destructive">
      <CircleAlertIcon />
      <Alert.Description>{message}</Alert.Description>
    </Alert.Root>
  {/if}

  <Card.Root>
    <Card.Header class="flex-row items-start justify-between gap-4">
      <div>
        <Card.Title>Offers</Card.Title>
        <Card.Description>
          {data.totals.redeemed.toLocaleString()} of {data.totals.issued.toLocaleString()} redeemed{data
            .totals.recordedCents
            ? `, ${money.format(data.totals.recordedCents / 100)} recorded`
            : ''}.
        </Card.Description>
      </div>
      {#if data.totals.issued && !data.restaurant.isDemo}
        <Button href="{base}/export" variant="outline" size="sm" download>
          <DownloadIcon />
          CSV
        </Button>
      {/if}
    </Card.Header>
    <Card.Content class="flex flex-col gap-6">
      <div class="flex flex-wrap gap-2">
        {#each FILTERS as f (f.value)}
          <Button
            href={f.value === 'all' ? base : `${base}?filter=${f.value}`}
            variant={data.filter === f.value ? 'secondary' : 'ghost'}
            size="sm"
          >
            {f.label}
          </Button>
        {/each}
      </div>

      <div class="overflow-x-auto">
        <Table.Root>
          <Table.Header>
            <Table.Row>
              <Table.Head>Code</Table.Head>
              <Table.Head>Guest</Table.Head>
              <Table.Head>Offer</Table.Head>
              <Table.Head>Issued</Table.Head>
              <Table.Head>Expires</Table.Head>
              <Table.Head>Status</Table.Head>
              <Table.Head class="text-right">Check</Table.Head>
              <Table.Head></Table.Head>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {#each data.offers.rows as row (row.id)}
              <Table.Row>
                <Table.Cell class="font-mono text-xs">{row.code}</Table.Cell>
                <Table.Cell>
                  <div class="flex flex-col">
                    <span class="font-medium">{row.firstName}</span>
                    <span class="text-xs text-muted-foreground">{row.email}</span>
                  </div>
                </Table.Cell>
                <Table.Cell>
                  <div class="flex flex-col">
                    <span>{row.description}</span>
                    <span class="text-xs text-muted-foreground">{row.campaignName}</span>
                  </div>
                </Table.Cell>
                <Table.Cell>{dateFormat.format(row.issuedAt)}</Table.Cell>
                <Table.Cell>{dateFormat.format(row.expiresAt)}</Table.Cell>
                <Table.Cell>
                  {#if status(row) === 'redeemed'}
                    <Badge class="rounded-full">Redeemed</Badge>
                  {:else if status(row) === 'expired'}
                    <Badge variant="secondary" class="rounded-full">Expired</Badge>
                  {:else}
                    <Badge variant="outline" class="rounded-full">Live</Badge>
                  {/if}
                </Table.Cell>
                <Table.Cell class="text-right tabular-nums">
                  {row.checkAmountCents === null ? '—' : money.format(row.checkAmountCents / 100)}
                </Table.Cell>
                <Table.Cell class="text-right">
                  <Button variant="ghost" size="sm" onclick={() => (editing = row)}>Correct</Button>
                </Table.Cell>
              </Table.Row>
            {:else}
              <Table.Row>
                <Table.Cell colspan={8} class="text-center text-muted-foreground">
                  {data.offers.total ? 'No offers on this page.' : 'No offers here.'}
                </Table.Cell>
              </Table.Row>
            {/each}
          </Table.Body>
        </Table.Root>
      </div>

      <Pager total={data.offers.total} page={data.offers.page} perPage={data.offers.perPage} />
    </Card.Content>
  </Card.Root>
</div>

<Dialog.Root open={editing !== null} onOpenChange={(open) => !open && (editing = null)}>
  <Dialog.Content class="sm:max-w-lg">
    {#if editing}
      {@const row = editing}
      <Dialog.Header>
        <Dialog.Title>Correct {row.code}</Dialog.Title>
        <Dialog.Description>
          {row.description} — {row.firstName}
        </Dialog.Description>
      </Dialog.Header>

      {#if message}
        <Alert.Root variant="destructive">
          <CircleAlertIcon />
          <Alert.Description>{message}</Alert.Description>
        </Alert.Root>
      {/if}

      <div class="flex flex-col gap-6">
        {#if row.redeemedAt}
          <form method="post" action="?/undo" use:enhance={track} class="flex flex-col gap-2">
            <input type="hidden" name="offerId" value={row.id} />
            <p class="text-sm font-medium">Redeemed {dateFormat.format(row.redeemedAt)}</p>
            <p class="text-sm text-muted-foreground">
              Undoing clears the redemption and any check amount, so staff can record the right one
              after it is redeemed again.
              {#if row.expiresAt <= new Date()}
                <span class="text-destructive">
                  This offer expired {dateFormat.format(row.expiresAt)} — undoing alone will not make
                  it usable. Extend it below as well.
                </span>
              {/if}
            </p>
            <Button type="submit" variant="outline" disabled={submitting} class="self-start">
              {#if submitting}<Spinner />{/if}
              Undo redemption
            </Button>
          </form>

          <form
            method="post"
            action="?/recordCheck"
            use:enhance={track}
            class="flex flex-col gap-2"
          >
            <input type="hidden" name="offerId" value={row.id} />
            <Field.Field>
              <Field.Label for="amount">Check amount</Field.Label>
              <Input
                id="amount"
                name="amount"
                type="number"
                step="0.01"
                min="0.01"
                placeholder="0.00"
                value={row.checkAmountCents === null
                  ? ''
                  : (row.checkAmountCents / 100).toFixed(2)}
              />
              <Field.Description>
                Overwrites what staff recorded. Leave empty to clear it.
              </Field.Description>
            </Field.Field>
            <Button type="submit" variant="outline" disabled={submitting} class="self-start">
              {#if submitting}<Spinner />{/if}
              Save amount
            </Button>
          </form>
        {:else}
          <p class="text-sm text-muted-foreground">
            This offer is not redeemed, so there is nothing to undo.
          </p>
        {/if}

        <form method="post" action="?/extend" use:enhance={track} class="flex flex-col gap-2">
          <input type="hidden" name="offerId" value={row.id} />
          <Field.Field>
            <Field.Label for="days">Extend expiry</Field.Label>
            <Input id="days" name="days" type="number" min="1" max="365" value="14" />
            <Field.Description>
              Days from today, ending at close of business. Currently expires {dateFormat.format(
                row.expiresAt
              )}.
            </Field.Description>
          </Field.Field>
          <Button
            type="submit"
            variant="outline"
            disabled={submitting || row.redeemedAt !== null}
            class="self-start"
          >
            {#if submitting}<Spinner />{/if}
            Extend
          </Button>
        </form>
      </div>
    {/if}
  </Dialog.Content>
</Dialog.Root>
