<script lang="ts">
  import { untrack } from 'svelte';
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import Seo from '$lib/components/seo.svelte';
  import RestaurantFields from '$lib/components/admin/restaurant-fields.svelte';
  import SetupGaps from '$lib/components/admin/setup-gaps.svelte';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Card from '$lib/components/ui/card';
  import * as Dialog from '$lib/components/ui/dialog';
  import * as Field from '$lib/components/ui/field';
  import { Input } from '$lib/components/ui/input';
  import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
  import ChartNoAxesColumnIcon from '@lucide/svelte/icons/chart-no-axes-column';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import MailPlusIcon from '@lucide/svelte/icons/mail-plus';
  import QrCodeIcon from '@lucide/svelte/icons/qr-code';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let submitting = $state(false);
  let pauseDialogOpen = $state(false);
  let inviteOpen = $state(false);
  // The owner whose removal is being confirmed; null closes the dialog. One
  // dialog for the whole list rather than one per row, keyed by the row.
  let removing: { id: string; email: string } | null = $state(null);
  const justCreated = page.url.searchParams.has('created');

  // Seeded from the saved restaurant once, then owned by the form: re-deriving
  // would wipe an in-progress edit every time the page data refreshed. untrack
  // states that intent rather than leaving it to be inferred.
  let values = $state(
    untrack(() => ({
      name: data.restaurant.name,
      slug: data.restaurant.slug,
      offerDescription: data.restaurant.offerDescription,
      welcomePromoCode: data.restaurant.welcomePromoCode,
      orderingUrl: data.restaurant.orderingUrl ?? '',
      timezone: data.restaurant.timezone,
      contactEmail: data.restaurant.contactEmail ?? '',
      googleReviewUrl: data.restaurant.googleReviewUrl ?? '',
      googlePlaceId: data.restaurant.googlePlaceId ?? '',
      address: data.restaurant.address ?? ''
    }))
  );

  let paused = $derived(data.restaurant.pausedAt !== null);

  let invited = $derived(form && 'invited' in form ? form : null);
  let inviteMessage = $derived(form && 'inviteMessage' in form ? form.inviteMessage : null);

  function track() {
    submitting = true;
    return async ({ update }: { update: (opts?: { reset?: boolean }) => Promise<void> }) => {
      submitting = false;
      pauseDialogOpen = false;
      removing = null;
      await update({ reset: false });
    };
  }

  /**
   * The invite's own callback, because `track` closes the dialogs it belongs to
   * and this one must not: the result renders inside the invite dialog, so a
   * failure keeps what was typed and one field can be corrected instead of
   * retyping everything. The admin dismisses it themselves. Only a success
   * clears the fields.
   */
  function trackInvite() {
    submitting = true;
    return async ({
      result,
      update
    }: {
      result: { type: string };
      update: (opts?: { reset?: boolean }) => Promise<void>;
    }) => {
      submitting = false;
      await update({ reset: result.type === 'success' });
    };
  }
</script>

<Seo title={data.restaurant.name} description="Restaurant settings." noindex />

<Button href="/admin" variant="ghost" size="sm" class="mb-4">
  <ArrowLeftIcon />
  All restaurants
</Button>

<div class="mb-6 flex flex-wrap items-center gap-3">
  <h2 class="font-display text-2xl font-semibold">{data.restaurant.name}</h2>
  {#if data.restaurant.isDemo}
    <Badge variant="secondary" class="rounded-full">Demo</Badge>
  {/if}
  {#if paused}
    <Badge variant="destructive" class="rounded-full">Paused</Badge>
  {/if}
</div>

{#if justCreated}
  <Alert.Root class="mb-6">
    <CircleCheckIcon />
    <Alert.Title>Restaurant created</Alert.Title>
    <Alert.Description>
      Open the signup QR code page to print the code, then invite the owner from the Access card
      below.
    </Alert.Description>
  </Alert.Root>
{/if}

<!-- Only the outcome that outlives the dialog. A successful invite is already
     visible: the Access card gains the owner, and Setup loses its gap, on the
     same update. An email that did not send is the one thing the admin still
     has to act on after dismissing. -->
{#if invited && !invited.emailSent}
  <Alert.Root variant="destructive" class="mb-6">
    <CircleAlertIcon />
    <Alert.Title>Invite email not sent</Alert.Title>
    <Alert.Description>
      {invited.email}'s account exists and they can sign in with an emailed code — but the invite
      itself could not be delivered. Let them know directly, or invite again to retry.
    </Alert.Description>
  </Alert.Root>
{/if}

{#if form && 'saved' in form}
  <Alert.Root class="mb-6">
    <CircleCheckIcon />
    <Alert.Description>Changes saved.</Alert.Description>
  </Alert.Root>
{/if}

{#if form && 'removed' in form}
  <Alert.Root class="mb-6">
    <CircleCheckIcon />
    <Alert.Description>
      {#if form.email}{form.email} no longer has access to this restaurant.{:else}That owner was already removed.{/if}
    </Alert.Description>
  </Alert.Root>
{/if}

{#if form && 'removeMessage' in form}
  <!-- Not the `message` slot inside the settings form: an owner-removal
       failure rendered under the timezone field reads as a failed save. -->
  <Alert.Root variant="destructive" class="mb-6">
    <CircleAlertIcon />
    <Alert.Description>{form.removeMessage}</Alert.Description>
  </Alert.Root>
{/if}

<div class="grid gap-6 lg:grid-cols-[1fr_20rem]">
  <Card.Root>
    <Card.Header>
      <Card.Title>Settings</Card.Title>
    </Card.Header>
    <Card.Content>
      <form
        method="post"
        action="?/save"
        enctype="multipart/form-data"
        use:enhance={track}
      >
        <Field.FieldGroup>
          <RestaurantFields
            bind:values
            timezones={data.timezones}
            placesEnabled={data.placesEnabled}
            editingSlug
            currentLogoKey={data.restaurant.logoKey}
            logoAccept={data.logoAccept}
          />

          {#if form?.message}
            <Alert.Root variant="destructive">
              <CircleAlertIcon />
              <Alert.Description>{form.message}</Alert.Description>
            </Alert.Root>
          {/if}

          <Button type="submit" disabled={submitting}>
            {#if submitting}<Spinner />{/if}
            Save changes
          </Button>
        </Field.FieldGroup>
      </form>
    </Card.Content>
  </Card.Root>

  <div class="flex flex-col gap-6">
    {#if data.setup.kind !== 'ready'}
      <!-- Only when there is something to say. A permanent green "all good"
           card is scenery; this one appears exactly when it has a point. -->
      <Card.Root>
        <Card.Header>
          <Card.Title>Setup</Card.Title>
          <Card.Description>
            {#if data.setup.kind === 'demo'}
              The demo restaurant is exempt: its redemption page is deliberately login-free, and
              CustomersFly really is the advertiser behind its emails.
            {:else}
              Each of these still works without the missing piece — it just quietly does less.
            {/if}
          </Card.Description>
        </Card.Header>
        <Card.Content>
          <SetupGaps state={data.setup} variant="full" />
        </Card.Content>
      </Card.Root>
    {/if}

    <Card.Root>
      <Card.Header>
        <Card.Title>Dashboard</Card.Title>
        <Card.Description>
          What the owner sees: results, campaigns and settings.
        </Card.Description>
      </Card.Header>
      <Card.Content>
        <Button href="/dashboard/{data.restaurant.slug}" variant="outline">
          <ChartNoAxesColumnIcon />
          Open dashboard
        </Button>
      </Card.Content>
    </Card.Root>

    <Card.Root>
      <Card.Header>
        <Card.Title>Signup QR code</Card.Title>
        <Card.Description>
          The code guests scan to join, and the printable PDF for the tables.
        </Card.Description>
      </Card.Header>
      <Card.Content>
        <Button href="/admin/restaurants/{data.restaurant.id}/qr" variant="outline">
          <QrCodeIcon />
          QR code &amp; print PDF
        </Button>
      </Card.Content>
    </Card.Root>

    <Card.Root>
      <Card.Header>
        <Card.Title>Campaign</Card.Title>
        <Card.Description>
          {#if paused}
            Paused — signups are still recorded, but nothing is sent.
          {:else}
            Running — guests get their welcome offer as they sign up.
          {/if}
        </Card.Description>
      </Card.Header>
      <Card.Content>
        {#if paused}
          <form method="post" action="?/togglePause" use:enhance={track}>
            <Button type="submit" disabled={submitting}>
              {#if submitting}<Spinner />{/if}
              Resume campaign
            </Button>
          </form>
        {:else}
          <Button variant="outline" onclick={() => (pauseDialogOpen = true)}>
            Pause campaign
          </Button>
        {/if}
      </Card.Content>
    </Card.Root>

    <Card.Root>
      <Card.Header>
        <Card.Title>Records</Card.Title>
        <Card.Description>
          This restaurant's guests and the offers it has issued them.
        </Card.Description>
      </Card.Header>
      <Card.Content class="flex flex-col items-start gap-3">
        <Button href="/admin/restaurants/{data.restaurant.id}/customers" variant="outline">
          Customers
        </Button>
        <Button href="/admin/restaurants/{data.restaurant.id}/offers" variant="outline">
          Offers and redemptions
        </Button>
        <Button href="/admin/restaurants/{data.restaurant.id}/sends" variant="outline">
          Failed sends
          {#if data.failedSends}
            <Badge variant="destructive" class="rounded-full">{data.failedSends}</Badge>
          {/if}
        </Button>
      </Card.Content>
    </Card.Root>

    <Card.Root>
      <Card.Header>
        <Card.Title>Access</Card.Title>
      </Card.Header>
      <Card.Content class="flex flex-col gap-3 text-sm">
        <div>
          <p class="text-muted-foreground">Owners</p>
          {#if data.owners.length}
            <ul class="flex flex-col gap-1">
              {#each data.owners as owner (owner.id)}
                <li class="flex items-center justify-between gap-2">
                  <span class="min-w-0 truncate">{owner.email}</span>
                  <!-- Named per owner: sighted users read the email beside the
                       button, but it is a sibling, so a reader tabbing the
                       list would otherwise hear "Remove" several times with
                       nothing to tell them apart. -->
                  <Button
                    variant="ghost"
                    size="sm"
                    class="shrink-0 text-muted-foreground hover:text-destructive"
                    aria-label="Remove {owner.email}"
                    onclick={() => (removing = { id: owner.id, email: owner.email })}
                  >
                    Remove
                  </Button>
                </li>
              {/each}
            </ul>
          {:else}
            <p class="text-muted-foreground">None yet</p>
          {/if}
        </div>
        <!-- Beside the owners it creates, and the only place an owner can be
             invited from — the restaurant list deliberately carries no second
             button for it. -->
        <Button variant="outline" size="sm" class="self-start" onclick={() => (inviteOpen = true)}>
          <MailPlusIcon />
          Invite owner
        </Button>
      </Card.Content>
    </Card.Root>
  </div>
</div>

<Dialog.Root bind:open={inviteOpen}>
  <Dialog.Content>
    <Dialog.Header>
      <Dialog.Title>Invite an owner to {data.restaurant.name}</Dialog.Title>
      <Dialog.Description>
        We'll create their account and email them a link to sign in. There's no password — they get
        a code by email each time. An address that already owns somewhere gains this restaurant
        rather than being refused.
      </Dialog.Description>
    </Dialog.Header>
    <!-- Inside Dialog.Content: the dialog is portalled to the end of the
         document, so a form wrapping it would not contain this. -->
    <form method="post" action="?/inviteOwner" use:enhance={trackInvite}>
      <Field.FieldGroup>
        <Field.Field>
          <Field.FieldLabel for="owner-name">Name</Field.FieldLabel>
          <Input id="owner-name" name="name" autocomplete="off" required />
        </Field.Field>
        <Field.Field>
          <Field.FieldLabel for="owner-email">Email</Field.FieldLabel>
          <Input id="owner-email" name="email" type="email" autocomplete="off" required />
        </Field.Field>
        {#if inviteMessage}
          <Alert.Root variant="destructive">
            <CircleAlertIcon />
            <Alert.Description>{inviteMessage}</Alert.Description>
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

<AlertDialog.Root open={removing !== null} onOpenChange={(open) => !open && (removing = null)}>
  <AlertDialog.Content>
    <AlertDialog.Header>
      <AlertDialog.Title>Remove {removing?.email}?</AlertDialog.Title>
      <AlertDialog.Description>
        They lose access to {data.restaurant.name} straight away — the dashboard, its campaigns
        and its settings. Their account stays, along with any other restaurant it holds, and
        inviting them again gives this one back.
      </AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
      <!-- The form lives inside Content: the dialog is portalled to the end of
           the document, so a form wrapping the dialog would not contain it. -->
      <form method="post" action="?/removeOwner" use:enhance={track}>
        <input type="hidden" name="userId" value={removing?.id ?? ''} />
        <AlertDialog.Action type="submit">Remove owner</AlertDialog.Action>
      </form>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>

<AlertDialog.Root bind:open={pauseDialogOpen}>
  <AlertDialog.Content>
    <AlertDialog.Header>
      <AlertDialog.Title>Pause {data.restaurant.name}?</AlertDialog.Title>
      <AlertDialog.Description>
        The signup page stays live and keeps recording guests, their consent and their offers —
        but nothing is sent while paused: no welcome email, no welcome text, and none of the
        follow-up automation.
      </AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
      <form method="post" action="?/togglePause" use:enhance={track}>
        <AlertDialog.Action type="submit">Pause campaign</AlertDialog.Action>
      </form>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
