<script lang="ts">
  import { untrack } from 'svelte';
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import Seo from '$lib/components/seo.svelte';
  import RestaurantFields from '$lib/components/admin/restaurant-fields.svelte';
  import SetupGaps from '$lib/components/admin/setup-gaps.svelte';
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Card from '$lib/components/ui/card';
  import * as Dialog from '$lib/components/ui/dialog';
  import * as Field from '$lib/components/ui/field';
  import { Input } from '$lib/components/ui/input';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import CirclePauseIcon from '@lucide/svelte/icons/circle-pause';
  import CirclePlayIcon from '@lucide/svelte/icons/circle-play';
  import KeyRoundIcon from '@lucide/svelte/icons/key-round';
  import ListChecksIcon from '@lucide/svelte/icons/list-checks';
  import MailPlusIcon from '@lucide/svelte/icons/mail-plus';
  import MailWarningIcon from '@lucide/svelte/icons/mail-warning';
  import MousePointerClickIcon from '@lucide/svelte/icons/mouse-pointer-click';
  import SlidersHorizontalIcon from '@lucide/svelte/icons/sliders-horizontal';
  import UsersIcon from '@lucide/svelte/icons/users';
  import { cn } from '$lib/utils';
  import type { ActionData, PageData } from './$types';

  /**
   * A restaurant's overview.
   *
   * It used to be the restaurant's *only* page: a settings form beside a
   * column of six cards, three of which were doors to other pages wearing the
   * same shape as the three that were state. That is why nothing stood out —
   * "Dashboard", "Records" and "Signup QR code" were headings over a lone
   * button, sitting between two headings over a real decision.
   *
   * The doors moved to the band's rail above, where a door belongs, and what
   * is left here is the three things an admin *does* to a restaurant — finish
   * its setup, decide whether it sends, decide who can see it — plus the form
   * that holds everything else. The record counts stay, as counts: they are
   * how you tell a restaurant that is working from one that is merely
   * configured, and a number is a reason to click where a heading is not.
   */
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
  let base = $derived(`/admin/restaurants/${data.restaurant.id}`);
  let gapCount = $derived(data.setup.kind === 'gaps' ? data.setup.gaps.length : 0);

  let invited = $derived(form && 'invited' in form ? form : null);
  let inviteMessage = $derived(form && 'inviteMessage' in form ? form.inviteMessage : null);

  const number = new Intl.NumberFormat('en-US');

  /**
   * The three record pages, stated as the numbers in them.
   *
   * The rail above already navigates; these do not exist to duplicate it. They
   * exist because "12 guests, none of whom clicked" and "412 guests, 190 of
   * whom did" are the same restaurant on every other part of this page, and
   * that difference is the first thing an admin opening it wants to know.
   */
  let tiles = $derived([
    {
      href: `${base}/customers`,
      icon: UsersIcon,
      label: 'On the VIP list',
      value: number.format(data.activity.guests),
      detail: data.activity.guests === 1 ? 'guest has signed up' : 'guests have signed up',
      alarm: false
    },
    {
      href: `${base}/offers`,
      icon: MousePointerClickIcon,
      label: 'Ordering links',
      value: `${number.format(data.activity.clicked)}/${number.format(data.activity.issued)}`,
      detail: data.activity.issued
        ? // The rate is the pair above said as one number — rounded, because a
          // decimal here would imply a precision the click count does not have.
          `${Math.round((data.activity.clicked / data.activity.issued) * 100)}% of offers clicked`
        : 'no offers issued yet',
      alarm: false
    },
    {
      href: `${base}/sends`,
      icon: MailWarningIcon,
      label: 'Failed sends',
      value: number.format(data.failedSends),
      detail: data.failedSends ? 'never reached their guest' : 'everything was delivered',
      // The one tile that can be a problem, and it says so rather than relying
      // on the reader to notice a number is not zero.
      alarm: data.failedSends > 0
    }
  ]);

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

{#if justCreated}
  <Alert.Root class="mb-6">
    <CircleCheckIcon />
    <Alert.Title>Restaurant created</Alert.Title>
    <Alert.Description>
      Invite the owner from the Access panel below, then open QR &amp; print to get the table card
      made.
    </Alert.Description>
  </Alert.Root>
{/if}

<!-- Only the outcome that outlives the dialog. A successful invite is already
     visible: the Access panel gains the owner, and Setup loses its gap, on the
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

<!-- What this restaurant has actually done, and the way into the records
     behind each number. One divided strip rather than three cards: they are
     three readings of the same thing and are meant to be read across. -->
<div
  class="mb-6 grid grid-cols-1 divide-y divide-border overflow-hidden rounded-xl border bg-card/50 sm:grid-cols-3 sm:divide-x sm:divide-y-0"
>
  {#each tiles as tile (tile.href)}
    {@const Icon = tile.icon}
    <a
      href={tile.href}
      class="group/tile flex items-start gap-3 px-4 py-4 transition-colors hover:bg-primary/10 focus-visible:bg-primary/10 focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
    >
      <span
        class={cn(
          'mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-card ring-1 ring-foreground/10 transition-colors',
          tile.alarm
            ? 'text-destructive'
            : 'text-muted-foreground group-hover/tile:text-primary-ink group-focus-visible/tile:text-primary-ink'
        )}
      >
        <Icon class="size-4" />
      </span>
      <span class="min-w-0 flex-1">
        <span
          class="block text-[11px] font-semibold tracking-wide text-muted-foreground uppercase"
        >
          {tile.label}
        </span>
        <span
          class={cn(
            'block font-display text-2xl leading-tight font-semibold tabular-nums',
            tile.alarm && 'text-destructive'
          )}
        >
          {tile.value}
        </span>
        <span class="block text-xs text-muted-foreground">{tile.detail}</span>
      </span>
      <ArrowRightIcon
        class="mt-1 size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/tile:opacity-100 group-focus-visible/tile:opacity-100"
        aria-hidden="true"
      />
    </a>
  {/each}
</div>

{#if data.setup.kind !== 'ready'}
  <!-- Only when there is something to say, and full width when there is: a
       permanent green "all good" card is scenery, and a list of consequences
       squeezed into a 20rem rail is a list nobody finishes reading. -->
  <Card.Root class="mb-6">
    <Card.Header>
      <Card.Title class="flex items-center gap-2">
        <ListChecksIcon class="size-4 text-muted-foreground" />
        Setup
        {#if gapCount}
          <span class="rounded-full bg-muted px-2 py-0.5 text-xs font-medium tabular-nums">
            {gapCount} outstanding
          </span>
        {/if}
      </Card.Title>
      <Card.Description>
        {#if data.setup.kind === 'demo'}
          The demo restaurant is exempt: its ordering link is deliberately our own, and
          CustomersFly really is the advertiser behind its emails.
        {:else}
          Each of these still works without the missing piece — it just quietly does less. Fix them
          in the settings form below.
        {/if}
      </Card.Description>
    </Card.Header>
    <Card.Content>
      <SetupGaps state={data.setup} variant="full" />
    </Card.Content>
  </Card.Root>
{/if}

<div class="grid gap-6 lg:grid-cols-[1fr_20rem]">
  <Card.Root>
    <Card.Header>
      <Card.Title class="flex items-center gap-2">
        <SlidersHorizontalIcon class="size-4 text-muted-foreground" />
        Settings
      </Card.Title>
      <Card.Description>
        Everything the signup page, the welcome offer and the guest emails are built from.
      </Card.Description>
    </Card.Header>
    <Card.Content>
      <form method="post" action="?/save" enctype="multipart/form-data" use:enhance={track}>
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

  <!-- The rail follows the form down. The settings form is the longest thing
       on this page by a wide margin, and these two panels are what an admin
       scrolling it might want next — left unstuck they sit in the first
       screenful and leave a column of nothing beside the rest. -->
  <div class="flex flex-col gap-6 lg:sticky lg:top-6 lg:self-start">
    <!-- Sending, stated before it is switched. The heading used to be
         "Campaign" over a lone button, which named the machinery rather than
         the decision and left the current state to a sentence underneath. -->
    <Card.Root class={paused ? 'ring-1 ring-destructive/25' : ''}>
      <Card.Header>
        <Card.Title class="flex items-center gap-2">
          {#if paused}
            <CirclePauseIcon class="size-4 text-destructive" />
          {:else}
            <CirclePlayIcon class="size-4 text-primary-ink" />
          {/if}
          {paused ? 'Paused' : 'Sending'}
        </Card.Title>
        <Card.Description>
          {#if paused}
            The signup page still records guests, their consent and their offers — but no welcome
            message, no reminder and no review request goes out while this is set.
          {:else}
            Guests get their welcome offer as they sign up, and the follow-up automations run on
            schedule behind it.
          {/if}
        </Card.Description>
      </Card.Header>
      <Card.Content>
        {#if paused}
          <form method="post" action="?/togglePause" use:enhance={track}>
            <Button type="submit" disabled={submitting} class="w-full">
              {#if submitting}<Spinner />{/if}
              Resume sending
            </Button>
          </form>
        {:else}
          <Button variant="outline" class="w-full" onclick={() => (pauseDialogOpen = true)}>
            Pause sending
          </Button>
        {/if}
      </Card.Content>
    </Card.Root>

    <Card.Root>
      <Card.Header>
        <Card.Title class="flex items-center gap-2">
          <KeyRoundIcon class="size-4 text-muted-foreground" />
          Access
        </Card.Title>
        <Card.Description>
          {#if data.owners.length}
            {data.owners.length === 1 ? 'One owner sees' : `${data.owners.length} owners see`} this
            restaurant's dashboard.
          {:else}
            Nobody at the restaurant can see their results yet.
          {/if}
        </Card.Description>
      </Card.Header>
      <Card.Content class="flex flex-col gap-3">
        {#if data.owners.length}
          <ul class="flex flex-col gap-1.5">
            {#each data.owners as owner (owner.id)}
              <li class="flex items-center gap-2 rounded-lg border bg-background/50 py-1.5 pr-1 pl-2">
                <!-- An initial rather than a bullet: the list is short and the
                     addresses are long, so the first letter is what the eye
                     actually finds a row by. Decoration — the address beside
                     it is the content. -->
                <span
                  class="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary-ink uppercase"
                  aria-hidden="true"
                >
                  {(owner.name || owner.email).trim().charAt(0)}
                </span>
                <span class="min-w-0 flex-1 truncate text-sm" title={owner.email}>
                  {owner.email}
                </span>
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
        {/if}
        <!-- Beside the owners it creates, and the only place an owner can be
             invited from — the restaurant list deliberately carries no second
             button for it. -->
        <Button variant="outline" size="sm" onclick={() => (inviteOpen = true)}>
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
        <AlertDialog.Action type="submit">Pause sending</AlertDialog.Action>
      </form>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
