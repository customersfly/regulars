<script lang="ts">
  import { enhance } from '$app/forms';
  import SetupGaps from '$lib/components/admin/setup-gaps.svelte';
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
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import KeyRoundIcon from '@lucide/svelte/icons/key-round';
  import MailPlusIcon from '@lucide/svelte/icons/mail-plus';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  type Restaurant = PageData['restaurants'][number];

  let submitting = $state(false);
  let inviteOpen = $state(false);
  let credentialOpen = $state(false);
  let target = $state<Restaurant | null>(null);

  let anyStale = $derived(data.jobs.some((job) => job.status === 'stale'));
  // `null` is a count that could not be taken, and is not the same as zero —
  // so it stays out of the total and the sentence says nothing rather than
  // reporting a loss of none.
  let agedOutTotal = $derived((data.agedOut.reminders ?? 0) + (data.agedOut.reviewRequests ?? 0));
  let agedOutSentence = $derived(
    [
      data.agedOut.reminders
        ? `${data.agedOut.reminders} reminder${data.agedOut.reminders === 1 ? '' : 's'}`
        : null,
      data.agedOut.reviewRequests
        ? `${data.agedOut.reviewRequests} review request${data.agedOut.reviewRequests === 1 ? '' : 's'}`
        : null
    ]
      .filter(Boolean)
      .join(' and ')
  );

  let needAttention = $derived(data.restaurants.filter((r) => r.setup.kind === 'gaps').length);

  let message = $derived(form && 'message' in form ? form.message : null);
  let invited = $derived(form && 'invited' in form ? form : null);
  let credential = $derived(form && 'credential' in form ? form : null);

  function openDialog(restaurant: Restaurant, kind: 'invite' | 'credential') {
    target = restaurant;
    inviteOpen = kind === 'invite';
    credentialOpen = kind === 'credential';
  }

  function track() {
    submitting = true;
    return async ({
      result,
      update
    }: {
      result: { type: string };
      update: (opts?: { reset?: boolean }) => Promise<void>;
    }) => {
      submitting = false;
      // The dialog is deliberately never closed from here, and the result is
      // rendered inside it. A failure keeps what was typed so one field can be
      // corrected instead of retyping everything; a success shows the new staff
      // password, which is displayed once and would be lost to an auto-close.
      // The admin dismisses the dialog themselves.
      await update({ reset: result.type === 'success' });
    };
  }
</script>

<Seo title="Admin" description="CustomersFly administration." noindex />

<!-- Only when no dialog is open; an open dialog shows the same message inside
     itself, next to the field that needs fixing. -->
{#if message && !inviteOpen && !credentialOpen}
  <Alert.Root variant="destructive" class="mb-6">
    <CircleAlertIcon />
    <Alert.Description>{message}</Alert.Description>
  </Alert.Root>
{/if}

{#if invited}
  <Alert.Root class="mb-6">
    <CircleCheckIcon />
    <Alert.Title>Owner account created</Alert.Title>
    <Alert.Description>
      {invited.email} can now sign in with an emailed code.
      {#if !invited.emailSent}
        The invite email could not be sent — let them know directly, or use the button again to
        retry.
      {/if}
    </Alert.Description>
  </Alert.Root>
{/if}

{#if credential}
  <Card.Root class="mb-6 border-primary/40">
    <Card.Header>
      <Card.Title>Staff password {credential.rotated ? 'rotated' : 'created'}</Card.Title>
      <Card.Description>
        This is the only time it's shown. Write it down before leaving this page — if it's lost,
        rotate it again.
        {#if credential.rotated}
          Anyone signed in with the old password has been signed out.
        {/if}
      </Card.Description>
    </Card.Header>
    <Card.Content class="flex flex-col gap-2">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span class="text-sm text-muted-foreground">Login</span>
        <span class="font-mono text-sm">{credential.email}</span>
      </div>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span class="text-sm text-muted-foreground">Password</span>
        <span class="font-mono text-lg font-bold tracking-[0.1em]">{credential.password}</span>
      </div>
    </Card.Content>
  </Card.Root>
{/if}

<Card.Root class="mb-6 {anyStale ? 'border-destructive/40' : ''}">
  <Card.Header>
    <Card.Title>Scheduled jobs</Card.Title>
    <Card.Description>
      The <span class="font-mono">customersfly-cron</span> worker drives all three. Each records
      itself here on every successful run, so silence is the only sign one has stopped — nothing
      else would show it.
    </Card.Description>
  </Card.Header>
  <Card.Content>
    <div class="overflow-x-auto">
      <Table.Root>
        <Table.Header>
          <Table.Row>
            <Table.Head>Job</Table.Head>
            <Table.Head>Last success</Table.Head>
            <Table.Head>Status</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {#each data.jobs as job (job.job)}
            <Table.Row>
              <Table.Cell class="font-medium">{job.label}</Table.Cell>
              <Table.Cell class="text-muted-foreground">
                {job.ageLabel ?? 'No run recorded yet'}
              </Table.Cell>
              <Table.Cell>
                {#if job.status === 'stale'}
                  <Badge variant="destructive" class="rounded-full">Overdue</Badge>
                {:else if job.status === 'never'}
                  <!-- Deliberately not red: on a fresh database this is simply
                       the state before the first run, and nothing distinguishes
                       it from a job that was never deployed. -->
                  <Badge variant="outline" class="rounded-full">Never run</Badge>
                {:else}
                  <Badge variant="secondary" class="rounded-full">Running</Badge>
                {/if}
              </Table.Cell>
            </Table.Row>
          {/each}
        </Table.Body>
      </Table.Root>
    </div>

    <!-- Zero-suppressed on purpose: this card's whole design is that silence
         means healthy, and a permanent "0 aged out" would be the one line on it
         that says nothing. Not red either — nothing has failed, and the jobs
         above are what red means here. -->
    {#if agedOutTotal > 0}
      <p class="text-muted-foreground mt-4 text-sm">
        <span class="text-foreground font-medium">{agedOutSentence}</span> reached the end of the
        sending window unsent in the last 24 hours. Offers are entering the window faster than the
        sequence drains it — these guests have no failed row to retry, because no send was ever
        attempted.
      </p>
    {/if}
  </Card.Content>
</Card.Root>

<Card.Root>
  <Card.Header class="flex-row items-start justify-between gap-4">
    <div>
      <Card.Title>Restaurants</Card.Title>
      <Card.Description>
        {#if needAttention > 0}
          <!-- Counted, not a ratio: the demo can never be in the numerator, so
               any denominator drawn from the full list understates how many
               restaurants were even eligible. -->
          {needAttention}
          {needAttention === 1 ? 'restaurant' : 'restaurants'} still {needAttention === 1
            ? 'needs'
            : 'need'} something before {needAttention === 1 ? 'it is' : "they're"} fully set up.
        {:else}
          Every restaurant account, what it still needs, and whether guests are actually using it.
        {/if}
      </Card.Description>
    </div>
    <Button href="/admin/restaurants/new" size="sm">
      <PlusIcon />
      New restaurant
    </Button>
  </Card.Header>
  <Card.Content>
    <div class="overflow-x-auto">
      <Table.Root>
        <Table.Header>
          <Table.Row>
            <Table.Head>Restaurant</Table.Head>
            <Table.Head>Setup</Table.Head>
            <Table.Head>Activity</Table.Head>
            <Table.Head class="text-right">Actions</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {#each data.restaurants as r (r.id)}
            <!-- `align-top` has to go on every cell, not on the row:
                 Table.Cell hard-codes `align-middle`, which beats anything
                 inherited. Without it a restaurant with three gaps centres its
                 name and buttons against the tall Setup cell. -->
            <Table.Row>
              <Table.Cell class="align-top">
                <div class="flex items-center gap-2">
                  {#if r.logoKey}
                    <img
                      src="/logos/{r.logoKey}"
                      alt=""
                      class="size-7 shrink-0 rounded-full object-cover"
                    />
                  {/if}
                  <div>
                    <div class="flex items-center gap-2">
                      <a
                        href="/admin/restaurants/{r.id}"
                        class="font-medium underline-offset-2 hover:underline"
                      >
                        {r.name}
                      </a>
                      {#if r.isDemo}
                        <Badge variant="secondary" class="rounded-full">Demo</Badge>
                      {/if}
                      {#if r.pausedAt}
                        <Badge variant="destructive" class="rounded-full">Paused</Badge>
                      {/if}
                    </div>
                    <a href="/{r.slug}/vip" class="text-xs text-muted-foreground hover:underline">
                      /{r.slug}/vip
                    </a>
                  </div>
                </div>
              </Table.Cell>
              <Table.Cell class="align-top">
                <SetupGaps state={r.setup} />
              </Table.Cell>
              <Table.Cell class="align-top">
                {#if r.activity.vips === 0}
                  <span class="text-sm text-muted-foreground">No signups yet</span>
                {:else}
                  <div class="text-sm">
                    {r.activity.vips}
                    {r.activity.vips === 1 ? 'VIP' : 'VIPs'} · {r.activity.redemptions} redeemed
                  </div>
                  {#if r.activity.lastSignup}
                    <!-- Recency, not just volume: a restaurant with 400 VIPs and
                         nothing for two months is the row worth opening, and a
                         count alone never says so. -->
                    <div class="text-xs text-muted-foreground">
                      last signup {r.activity.lastSignup}
                    </div>
                  {/if}
                {/if}
              </Table.Cell>
              <Table.Cell class="align-top text-right whitespace-nowrap">
                <Button variant="outline" size="sm" onclick={() => openDialog(r, 'invite')}>
                  <MailPlusIcon />
                  Invite owner
                </Button>
                <Button variant="outline" size="sm" onclick={() => openDialog(r, 'credential')}>
                  <KeyRoundIcon />
                  {r.hasStaffCredential ? 'Rotate staff' : 'Create staff'}
                </Button>
              </Table.Cell>
            </Table.Row>
          {:else}
            <Table.Row>
              <Table.Cell colspan={4} class="text-center text-muted-foreground">
                No restaurants yet.
              </Table.Cell>
            </Table.Row>
          {/each}
        </Table.Body>
      </Table.Root>
    </div>
  </Card.Content>
</Card.Root>

<!-- One dialog of each kind, pointed at whichever restaurant was picked, rather
     than a pair mounted per table row. -->
<Dialog.Root bind:open={inviteOpen}>
  <Dialog.Content>
    <Dialog.Header>
      <Dialog.Title>Invite an owner to {target?.name}</Dialog.Title>
      <Dialog.Description>
        We'll create their account and email them a link to sign in. There's no password — they get
        a code by email each time.
        {#if target?.owners.length}
          <!-- Shown here rather than as a column: one email belongs to one
               account, so inviting an address that already owns somewhere is
               refused outright. This is the moment that matters, and the list
               is the only place an owner can be invited from. -->
          <span class="mt-2 block">
            Already {target.owners.length === 1 ? 'an owner' : 'owners'} here:
            <span class="font-medium">{target.owners.map((o) => o.email).join(', ')}</span>
          </span>
        {/if}
      </Dialog.Description>
    </Dialog.Header>
    <form method="post" action="?/inviteOwner" use:enhance={track}>
      <input type="hidden" name="restaurantId" value={target?.id} />
      <Field.FieldGroup>
        <Field.Field>
          <Field.FieldLabel for="owner-name">Name</Field.FieldLabel>
          <Input id="owner-name" name="name" autocomplete="off" required />
        </Field.Field>
        <Field.Field>
          <Field.FieldLabel for="owner-email">Email</Field.FieldLabel>
          <Input id="owner-email" name="email" type="email" autocomplete="off" required />
        </Field.Field>
        {#if message}
          <Alert.Root variant="destructive">
            <CircleAlertIcon />
            <Alert.Description>{message}</Alert.Description>
          </Alert.Root>
        {:else if invited}
          <Alert.Root>
            <CircleCheckIcon />
            <Alert.Description>
              {invited.email} can now sign in with an emailed code.
              {#if !invited.emailSent}
                The invite email couldn't be sent — let them know directly.
              {/if}
            </Alert.Description>
          </Alert.Root>
        {/if}
        <Button type="submit" disabled={submitting}>
          {#if submitting}<Spinner />{/if}
          Create account and send invite
        </Button>
      </Field.FieldGroup>
    </form>
  </Dialog.Content>
</Dialog.Root>

<Dialog.Root bind:open={credentialOpen}>
  <Dialog.Content>
    <Dialog.Header>
      <Dialog.Title>
        {target?.hasStaffCredential ? 'Rotate' : 'Create'} the staff login for {target?.name}
      </Dialog.Title>
      <Dialog.Description>
        {#if target?.hasStaffCredential}
          A new password is generated and shown once. Everyone currently signed in with the old one
          is signed out — plan this around a shift change.
        {:else}
          Staff sign in as <span class="font-mono">{target?.staffEmail}</span> with a generated
          password, shown once here.
        {/if}
      </Dialog.Description>
    </Dialog.Header>
    <form method="post" action="?/staffCredential" use:enhance={track} class="flex flex-col gap-4">
      <input type="hidden" name="restaurantId" value={target?.id} />
      {#if message}
        <Alert.Root variant="destructive">
          <CircleAlertIcon />
          <Alert.Description>{message}</Alert.Description>
        </Alert.Root>
      {:else if credential}
        <Alert.Root>
          <CircleCheckIcon />
          <Alert.Description>
            Password {credential.rotated ? 'rotated' : 'created'}. Write it down — this is the only
            time it's shown.
            <span class="mt-1 block font-mono text-base font-bold tracking-[0.1em]">
              {credential.password}
            </span>
          </Alert.Description>
        </Alert.Root>
      {/if}
      <Button type="submit" disabled={submitting}>
        {#if submitting}<Spinner />{/if}
        {target?.hasStaffCredential ? 'Rotate password' : 'Create staff login'}
      </Button>
    </form>
  </Dialog.Content>
</Dialog.Root>
