<script lang="ts">
  import { untrack } from 'svelte';
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import Seo from '$lib/components/seo.svelte';
  import RestaurantFields from '$lib/components/admin/restaurant-fields.svelte';
  import SetupGaps from '$lib/components/admin/setup-gaps.svelte';
  import { SETTINGS_SECTIONS } from '$lib/components/admin/restaurant-form-sections';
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
  import UsersIcon from '@lucide/svelte/icons/users';
  import type { SetupCheckKey } from '$lib/server/setup-state';
  import { cn } from '$lib/utils';
  import type { ActionData, PageData } from './$types';

  /**
   * A restaurant's overview: setup, the provisioning facts, owner access and
   * whether it sends. The owner-facing fields are edited on the owner
   * dashboard, and navigation to the other pages is the rail's job, not
   * cards on this page.
   */
  let { data, form }: { data: PageData; form: ActionData } = $props();

  let submitting = $state(false);
  let pauseDialogOpen = $state(false);
  let inviteOpen = $state(false);
  // The owner whose removal is being confirmed; null closes the dialog.
  let removing: { id: string; email: string } | null = $state(null);
  const justCreated = page.url.searchParams.has('created');

  // Seeded once, then owned by the form: re-deriving would wipe an in-progress edit.
  let values = $state(untrack(() => saved()));

  /** The stored restaurant, in the shape the form edits it in. */
  function saved() {
    return {
      name: data.restaurant.name,
      slug: data.restaurant.slug,
      redemption: data.restaurant.redemption,
      timezone: data.restaurant.timezone,
      googleReviewUrl: data.restaurant.googleReviewUrl ?? '',
      googlePlaceId: data.restaurant.googlePlaceId ?? '',
      address: data.restaurant.address ?? ''
    };
  }

  // Compared through the trim `parseRestaurantSettings` applies, or a save
  // comes back still claiming to be unsaved. The slug is shown, never submitted.
  let dirty = $derived.by(() => {
    const stored = saved();
    return (
      values.name.trim() !== stored.name ||
      values.redemption !== stored.redemption ||
      values.timezone.trim() !== stored.timezone ||
      values.googleReviewUrl.trim() !== stored.googleReviewUrl ||
      values.googlePlaceId.trim() !== stored.googlePlaceId ||
      values.address.trim() !== stored.address
    );
  });

  function discard() {
    values = saved();
  }

  let paused = $derived(data.restaurant.pausedAt !== null);
  let base = $derived(`/admin/restaurants/${data.restaurant.id}`);
  let outstanding = $derived(
    new Set<SetupCheckKey>(data.setup.kind === 'gaps' ? data.setup.gaps.map((g) => g.key) : [])
  );
  let gapCount = $derived(outstanding.size);
  let settled = $derived(data.setupChecks.length - gapCount);

  let invited = $derived(form && 'invited' in form ? form : null);
  let inviteMessage = $derived(form && 'inviteMessage' in form ? form.inviteMessage : null);

  const number = new Intl.NumberFormat('en-US');

  // Where each setup gap is repaired: the owner-owned ones open the owner's
  // Settings in a new tab, the rest are sections of this page.
  let SETUP_TARGETS = $derived<
    Partial<Record<SetupCheckKey, { href: string; external?: boolean }>>
  >({
    'ordering-url': {
      href: `/dashboard/${data.restaurant.slug}/settings#ordering-site`,
      external: true
    },
    address: { href: '#identity' },
    'review-link': { href: '#contact' },
    'contact-email': {
      href: `/dashboard/${data.restaurant.slug}/settings#guest-replies`,
      external: true
    },
    owner: { href: '#access' }
  });

  // The demo's rows are visitors' walkthroughs, purged after a week, so its counts say so.
  let isDemo = $derived(data.setup.kind === 'demo');

  let tiles = $derived([
    {
      href: `${base}/customers`,
      icon: UsersIcon,
      label: 'On the VIP list',
      value: number.format(data.activity.guests),
      detail: isDemo
        ? 'demo visitors this week, purged after 7 days'
        : data.activity.guests === 1
          ? 'guest has signed up'
          : 'guests have signed up',
      alarm: false
    },
    {
      href: `${base}/offers`,
      icon: MousePointerClickIcon,
      // "All campaigns": the owner's Results counts welcome offers alone.
      label: 'Ordering links, all campaigns',
      value: `${number.format(data.activity.clicked)}/${number.format(data.activity.issued)}`,
      detail: data.activity.issued
        ? `${Math.round((data.activity.clicked / data.activity.issued) * 100)}% of every offer clicked`
        : isDemo
          ? 'no demo offers this week'
          : 'no offers issued yet',
      alarm: false
    },
    {
      href: `${base}/sends`,
      icon: MailWarningIcon,
      label: 'Failed sends',
      value: number.format(data.failedSends),
      detail: data.failedSends ? 'never reached their guest' : 'everything was delivered',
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

  /** The settings form's own callback: it keeps what was typed on a refusal. */
  function trackSave() {
    submitting = true;
    return async ({ update }: { update: (opts?: { reset?: boolean }) => Promise<void> }) => {
      submitting = false;
      await update({ reset: false });
    };
  }

  // Unlike `track`, this must not close the dialog: the result renders inside
  // it, and only a success clears the fields.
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
      Invite the owner from the Owner access panel below, then open QR &amp; print to get the table
      card made.
    </Alert.Description>
  </Alert.Root>
{/if}

<!-- A failed invite email is the one outcome the admin still has to act on after dismissing. -->
{#if invited && !invited.emailSent}
  <Alert.Root variant="destructive" class="mb-6">
    <CircleAlertIcon />
    <Alert.Title>Invite email not sent</Alert.Title>
    <Alert.Description>
      {invited.email}'s account exists and they can sign in with an emailed code, but the invite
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
      {#if form.email}{form.email} no longer has access to this restaurant.{:else}That owner was
        already removed.{/if}
    </Alert.Description>
  </Alert.Root>
{/if}

{#if form && 'removeMessage' in form}
  <!-- Not the settings form's `message` slot: there it reads as a failed save. -->
  <Alert.Root variant="destructive" class="mb-6">
    <CircleAlertIcon />
    <Alert.Description>{form.removeMessage}</Alert.Description>
  </Alert.Root>
{/if}

<div
  class="mb-6 grid grid-cols-1 divide-y divide-border overflow-hidden rounded-xl border bg-card/50 sm:grid-cols-3 sm:divide-x sm:divide-y-0"
>
  {#each tiles as tile (tile.href)}
    {@const Icon = tile.icon}
    <a
      href={tile.href}
      class="group/tile flex items-start gap-3 px-4 py-4 transition-colors hover:bg-primary/10 focus-visible:bg-primary/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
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
        <span class="block text-sm font-medium text-muted-foreground">{tile.label}</span>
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

{#if data.setup.kind === 'gaps'}
  <!-- Only when there is something to say; the demo draws no card either. -->
  <Card.Root class="mb-6">
    <Card.Header>
      <Card.Title class="flex flex-wrap items-center gap-2">
        <ListChecksIcon class="size-4 text-muted-foreground" />
        Setup
        {#if gapCount}
          <span class="rounded-full bg-muted px-2 py-0.5 text-xs font-medium tabular-nums">
            {settled} of {data.setupChecks.length} done
          </span>
        {/if}
      </Card.Title>
      <Card.Description>
        Each of these still works without the missing piece. It just quietly does less.
      </Card.Description>
    </Card.Header>
    <Card.Content>
      <!-- Each segment is its own check, in list order. Decoration: the count
           and the rows below say the same in text. -->
      <div class="mb-4 flex gap-1" aria-hidden="true">
        {#each data.setupChecks as check (check.key)}
          <span
            class={cn(
              'h-1.5 flex-1 rounded-full',
              outstanding.has(check.key) ? 'bg-muted' : 'bg-primary-ink'
            )}
          ></span>
        {/each}
      </div>
      <SetupGaps
        state={data.setup}
        variant="checklist"
        checks={data.setupChecks}
        targets={SETUP_TARGETS}
      />
    </Card.Content>
  </Card.Root>
{/if}

<!-- No table-of-contents rail beside the sections: the setup checklist jumps to them. -->
<div>
  <div class="flex min-w-0 flex-col gap-6">
    <form method="post" action="?/save" use:enhance={trackSave} class="flex flex-col gap-6">
      {#each SETTINGS_SECTIONS as section (section.id)}
        {@const Icon = section.icon}
        <section id={section.id} data-settings-section class="scroll-mt-24">
          <Card.Root>
            <Card.Header>
              <Card.Title class="flex items-center gap-2">
                <Icon class="size-4 text-muted-foreground" />
                {section.title}
              </Card.Title>
              <Card.Description class="max-w-prose">{section.blurb}</Card.Description>
            </Card.Header>
            <Card.Content>
              <Field.FieldGroup>
                <RestaurantFields
                  bind:values
                  section={section.id}
                  mode="settings"
                  timezones={data.timezones}
                  placesEnabled={data.placesEnabled}
                />
              </Field.FieldGroup>
            </Card.Content>
          </Card.Root>
        </section>
      {/each}

      {#if form?.message}
        <Alert.Root variant="destructive">
          <CircleAlertIcon />
          <Alert.Description>{form.message}</Alert.Description>
        </Alert.Root>
      {/if}

      <!-- The Save follows the scroll, and only while there is something to save. -->
      {#if dirty}
        <div
          class="sticky bottom-0 z-20 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3 shadow-sm"
        >
          <p class="flex items-center gap-2 text-sm text-muted-foreground">
            <span class="size-2 shrink-0 rounded-full bg-primary-ink" aria-hidden="true"></span>
            Unsaved changes
          </p>
          <div class="flex items-center gap-2">
            <Button type="button" variant="ghost" size="sm" onclick={discard}>Discard</Button>
            <Button type="submit" disabled={submitting}>
              {#if submitting}<Spinner />{/if}
              Save changes
            </Button>
          </div>
        </div>
      {/if}
    </form>

    <section id="access" data-settings-section class="scroll-mt-24">
      <Card.Root>
        <Card.Header>
          <Card.Title class="flex items-center gap-2">
            <KeyRoundIcon class="size-4 text-muted-foreground" />
            Owner access
          </Card.Title>
          <Card.Description>
            {#if data.owners.length}
              {data.owners.length === 1 ? 'One owner sees' : `${data.owners.length} owners see`} this
              restaurant's dashboard, its campaigns and these settings.
            {:else}
              Nobody at the restaurant can see their results yet.
            {/if}
          </Card.Description>
        </Card.Header>
        <Card.Content class="flex flex-col gap-3">
          {#if data.owners.length}
            <ul class="flex flex-col gap-1.5">
              {#each data.owners as owner (owner.id)}
                <li
                  class="flex items-center gap-2 rounded-lg border bg-background/50 py-1.5 pr-1 pl-2"
                >
                  <span
                    class="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary-ink uppercase"
                    aria-hidden="true"
                  >
                    {(owner.name || owner.email).trim().charAt(0)}
                  </span>
                  <span class="min-w-0 flex-1 truncate text-sm" title={owner.email}>
                    {owner.email}
                  </span>
                  <!-- Named per owner, or a screen reader hears "Remove" several times. -->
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
          <!-- The only place an owner can be invited from. -->
          <Button
            variant="outline"
            size="sm"
            class="self-start"
            onclick={() => (inviteOpen = true)}
          >
            <MailPlusIcon />
            Invite owner
          </Button>
        </Card.Content>
      </Card.Root>
    </section>

    <!-- Last: the only control here that changes what guests receive the moment it is clicked. -->
    <section id="sending" data-settings-section class="scroll-mt-24">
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
          <Card.Description class="max-w-prose">
            {#if paused}
              The signup page still records guests, their consent and their offers, but no welcome
              message, no reminder and no review request goes out while this is set.
            {:else}
              Guests get their welcome offer as they sign up, and the follow-up automations run on
              schedule behind it.
            {/if}
            {#if isDemo}
              The demo is exempt from setup: its ordering link is deliberately our own, and
              CustomersFly really is the advertiser behind its emails.
            {/if}
          </Card.Description>
        </Card.Header>
        <Card.Content>
          {#if paused}
            <form method="post" action="?/togglePause" use:enhance={track}>
              <Button type="submit" disabled={submitting}>
                {#if submitting}<Spinner />{/if}
                Resume sending
              </Button>
            </form>
          {:else}
            <Button variant="outline" onclick={() => (pauseDialogOpen = true)}>
              Pause sending
            </Button>
          {/if}
        </Card.Content>
      </Card.Root>
    </section>
  </div>
</div>

<Dialog.Root bind:open={inviteOpen}>
  <Dialog.Content>
    <Dialog.Header>
      <Dialog.Title>Invite an owner to {data.restaurant.name}</Dialog.Title>
      <Dialog.Description>
        We'll create their account and email them a link to sign in. There's no password. They get a
        code by email each time. An address that already owns somewhere gains this restaurant rather
        than being refused.
      </Dialog.Description>
    </Dialog.Header>
    <!-- Inside Dialog.Content: the dialog is portalled, so a form wrapping it would not contain this. -->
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
                The invite email couldn't be sent. Let them know directly.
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
        They lose access to {data.restaurant.name} straight away: the dashboard, its campaigns and its
        settings. Their account stays, along with any other restaurant it holds, and inviting them again
        gives this one back.
      </AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
      <!-- Inside Content: the dialog is portalled, so a form wrapping it would not contain this. -->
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
        The signup page stays live and keeps recording guests, their consent and their offers, but
        nothing is sent while paused: no welcome email, no welcome text, and none of the follow-up
        automation.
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
