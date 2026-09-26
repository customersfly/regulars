<script lang="ts">
  import { formatCount, formatPercent } from '$lib/format';
  import { monogramLetter } from '$lib/monogram';
  import { untrack } from 'svelte';
  import type { SubmitFunction } from '@sveltejs/kit';
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import Seo from '$lib/components/seo.svelte';
  import Notice from '$lib/components/admin/notice.svelte';
  import RestaurantFields, {
    type RestaurantSectionId
  } from '$lib/components/admin/restaurant-fields.svelte';
  import SetupGaps from '$lib/components/admin/setup-gaps.svelte';
  import Chip from '$lib/components/admin/chip.svelte';
  import { INK_BUTTON, OUTLINE_BUTTON } from '$lib/components/admin/styles';
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Dialog from '$lib/components/ui/dialog';
  import * as Field from '$lib/components/ui/field';
  import { Input } from '$lib/components/ui/input';
  import MailPlusIcon from '@lucide/svelte/icons/mail-plus';
  import type { SetupCheckKey } from '$lib/server/setup-state';
  import { cn } from '$lib/utils';
  import type { ActionData, PageData } from './$types';

  /**
   * A restaurant's overview: setup, the provisioning facts, owner access and
   * whether it sends. The owner-facing fields are edited on the owner
   * dashboard, and navigation to the other pages is the band's job, not
   * cards on this page.
   */
  let { data, form }: { data: PageData; form: ActionData } = $props();

  /**
   * The provisioning facts alone, since the owner fields are edited on the
   * owner dashboard: no `brand`, and `offer` and `contact` reduced to one admin
   * field each. The ids stay the create form's, and the setup checklist links to them.
   */
  const SETTINGS_SECTIONS: readonly { id: RestaurantSectionId; title: string; blurb: string }[] = [
    {
      id: 'identity',
      title: 'The restaurant',
      blurb:
        'Who this is, where its signup page lives, the clock its send times are read against, and the address the law puts in the footer of every guest email.'
    },
    {
      id: 'offer',
      title: 'How guests redeem',
      blurb:
        'Whether an offer link opens the ordering site, a page for staff, or both. Set by us, because it changes what every link already in guests’ inboxes does.'
    },
    {
      id: 'contact',
      title: 'Reviews',
      blurb:
        'Where the review request sends a guest a day or two after they use their gift. Without it, no review request is ever sent.'
    }
  ];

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
  let settled = $derived(
    data.setupChecks.length - (data.setup.kind === 'gaps' ? data.setup.gaps.length : 0)
  );

  let invited = $derived(form && 'invited' in form ? form : null);
  let inviteMessage = $derived(form && 'inviteMessage' in form ? form.inviteMessage : null);

  // Where each setup gap is repaired: the owner-owned ones open the owner's
  // Settings in a new tab, the rest are sections of this page.
  let setupTargets = $derived<Partial<Record<SetupCheckKey, { href: string; external?: boolean }>>>(
    {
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
    }
  );

  // The demo's rows are visitors' walkthroughs, purged after a week, so its counts say so.
  let isDemo = $derived(data.setup.kind === 'demo');

  let tiles = $derived([
    {
      href: `${base}/customers`,
      label: 'On the VIP list',
      value: formatCount(data.activity.guests),
      detail: isDemo
        ? 'demo visitors this week, purged after 7 days'
        : data.activity.guests === 1
          ? 'guest has signed up'
          : 'guests have signed up',
      alarm: false
    },
    {
      href: `${base}/offers`,
      // "All campaigns": the owner's Results counts welcome offers alone.
      label: 'Ordering links, all campaigns',
      value: `${formatCount(data.activity.clicked)}/${formatCount(data.activity.issued)}`,
      detail: data.activity.issued
        ? `${formatPercent(data.activity.clicked / data.activity.issued)} of every offer clicked`
        : isDemo
          ? 'no demo offers this week'
          : 'no offers issued yet',
      alarm: false
    },
    {
      href: `${base}/sends`,
      label: 'Failed sends',
      value: formatCount(data.failedSends),
      detail: data.failedSends ? 'never reached their guest' : 'everything was delivered',
      alarm: data.failedSends > 0
    }
  ]);

  // Also the settings form's: `reset: false` keeps what was typed on a refusal.
  const track: SubmitFunction = () => {
    submitting = true;
    return async ({ update }) => {
      submitting = false;
      pauseDialogOpen = false;
      removing = null;
      await update({ reset: false });
    };
  };

  // Unlike `track`, this must not close the dialog: the result renders inside
  // it, and only a success clears the fields.
  const trackInvite: SubmitFunction = () => {
    submitting = true;
    return async ({ result, update }) => {
      submitting = false;
      await update({ reset: result.type === 'success' });
    };
  };
</script>

<Seo title={data.restaurant.name} description="Restaurant settings." noindex />

{#if justCreated}
  <Notice class="mb-5" title="Restaurant created">
    Invite the owner from the Owner access panel below, then open QR &amp; print to get the table
    card made.
  </Notice>
{/if}

<!-- A failed invite email is the one outcome the admin still has to act on after dismissing. -->
{#if invited && !invited.emailSent}
  <Notice class="mb-5" tone="alert" title="Invite email not sent">
    {invited.email}'s account exists and they can sign in with an emailed code, but the invite
    itself could not be delivered. Let them know directly, or invite again to retry.
  </Notice>
{/if}

{#if form && 'saved' in form}
  <Notice class="mb-5">Changes saved.</Notice>
{/if}

{#if form && 'removed' in form}
  <Notice class="mb-5">
    {#if form.email}{form.email} no longer has access to this restaurant.{:else}That owner was
      already removed.{/if}
  </Notice>
{/if}

{#if form && 'removeMessage' in form}
  <!-- Not the settings form's `message` slot: there it reads as a failed save. -->
  <Notice class="mb-5" tone="alert">{form.removeMessage}</Notice>
{/if}

<div class="mb-5 grid gap-4 sm:grid-cols-3">
  {#each tiles as tile (tile.href)}
    <a
      href={tile.href}
      class="flex flex-col gap-1.5 rounded-3xl bg-card p-5 shadow-hard hover:bg-accent"
    >
      <span class="text-[13px] leading-relaxed text-muted-foreground">{tile.label}</span>
      <span class={cn('font-display text-4xl', tile.alarm && 'text-destructive')}>
        {tile.value}
      </span>
      <span class="text-[13px] leading-relaxed text-muted-foreground">{tile.detail}</span>
    </a>
  {/each}
</div>

<div class="mb-5 grid items-start gap-4 lg:grid-cols-[1.4fr_1fr]">
  {#if data.setup.kind === 'gaps'}
    <!-- Only when there is something to say; the demo draws no card either. -->
    <section class="rounded-3xl bg-card p-6 shadow-hard">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-xl font-bold">Setup</h2>
        <Chip class="tabular-nums">{settled} of {data.setupChecks.length} done</Chip>
      </div>
      <p class="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
        Each of these still works without the missing piece. It just quietly does less.
      </p>

      <!-- Decoration: the count above and the rows below say the same in text. -->
      <div class="mt-4 h-2 overflow-hidden rounded-full bg-background" aria-hidden="true">
        <div
          class="h-full bg-foreground transition-[width] duration-500"
          style="width: {(settled / data.setupChecks.length) * 100}%"
        ></div>
      </div>

      <div class="mt-4">
        <SetupGaps
          state={data.setup}
          variant="checklist"
          checks={data.setupChecks}
          targets={setupTargets}
        />
      </div>
    </section>
  {/if}

  <div class="flex flex-col gap-4">
    <section id="access" class="scroll-mt-24 rounded-3xl bg-card p-6 shadow-hard">
      <h2 class="text-xl font-bold">Owner access</h2>
      <p class="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
        {#if data.owners.length}
          {data.owners.length === 1 ? 'One owner sees' : `${data.owners.length} owners see`} this restaurant's
          dashboard, its campaigns and these settings.
        {:else}
          Nobody at the restaurant can see their results yet.
        {/if}
      </p>

      {#if data.owners.length}
        <ul class="mt-4 flex flex-col divide-y divide-background">
          {#each data.owners as owner (owner.id)}
            <li class="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
              <span
                class="flex size-9 shrink-0 items-center justify-center rounded-full bg-background font-display text-sm"
                aria-hidden="true"
              >
                {monogramLetter(owner.name || owner.email)}
              </span>
              <div class="min-w-0 flex-1">
                {#if owner.name}
                  <p class="truncate text-sm font-semibold">{owner.name}</p>
                {/if}
                <p class="truncate text-[13px] text-muted-foreground" title={owner.email}>
                  {owner.email}
                </p>
              </div>
              <!-- Named per owner, or a screen reader hears "Remove" several times. -->
              <Button
                variant="outline"
                size="cta-sm"
                class="shrink-0 {OUTLINE_BUTTON}"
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
      <div class="mt-4">
        <Button
          variant="ghost"
          size="cta-sm"
          class={INK_BUTTON}
          onclick={() => (inviteOpen = true)}
        >
          <MailPlusIcon />
          Invite owner
        </Button>
      </div>
    </section>

    <!-- Last: the only control here that changes what guests receive the moment it is clicked. -->
    <section id="sending" class="scroll-mt-24 rounded-3xl bg-card p-6 shadow-hard">
      <h2 class="text-xl font-bold">{paused ? 'Paused' : 'Sending'}</h2>
      <p class="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
        {#if paused}
          The signup page still records guests, their consent and their offers, but no welcome
          message, no reminder and no review request goes out while this is set.
        {:else}
          Guests get their welcome offer as they sign up, and the follow-up automations run on
          schedule behind it.
        {/if}
        {#if isDemo}
          The demo is exempt from setup: its ordering link is deliberately our own, and CustomersFly
          really is the advertiser behind its emails.
        {/if}
      </p>
      <div class="mt-4">
        {#if paused}
          <form method="post" action="?/togglePause" use:enhance={track}>
            <Button
              type="submit"
              variant="ghost"
              size="cta-sm"
              class={INK_BUTTON}
              disabled={submitting}
            >
              {#if submitting}<Spinner />{/if}
              Resume sending
            </Button>
          </form>
        {:else}
          <Button
            variant="outline"
            size="cta-sm"
            class={OUTLINE_BUTTON}
            onclick={() => (pauseDialogOpen = true)}
          >
            Pause sending
          </Button>
        {/if}
      </div>
    </section>
  </div>
</div>

<!-- No table-of-contents rail beside the sections: the setup checklist jumps to them. -->
<form method="post" action="?/save" use:enhance={track} class="flex flex-col gap-4">
  {#each SETTINGS_SECTIONS as section (section.id)}
    <section id={section.id} class="scroll-mt-24 rounded-3xl bg-card p-6 shadow-hard">
      <h2 class="text-xl font-bold">{section.title}</h2>
      <p class="mt-1.5 max-w-prose text-[13px] leading-relaxed text-muted-foreground">
        {section.blurb}
      </p>
      <div class="mt-5">
        <Field.FieldGroup>
          <RestaurantFields
            bind:values
            section={section.id}
            mode="settings"
            timezones={data.timezones}
            placesEnabled={data.placesEnabled}
          />
        </Field.FieldGroup>
      </div>
    </section>
  {/each}

  {#if form?.message}
    <Notice tone="alert">{form.message}</Notice>
  {/if}

  <!-- The Save follows the scroll, and only while there is something to save. -->
  {#if dirty}
    <div
      class="sticky bottom-0 z-20 flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-foreground py-3 pr-3 pl-5 text-background"
    >
      <p class="text-sm font-bold">Unsaved changes</p>
      <div class="flex items-center gap-2">
        <!-- The outline is the bar's own ink at low alpha, so it reads on the
             charcoal bar in the light and on its inverse in the dark. -->
        <Button
          type="button"
          variant="ghost"
          size="cta-sm"
          class="border-2 border-background/40 font-bold text-background hover:bg-background/10 hover:text-background"
          onclick={discard}
        >
          Discard
        </Button>
        <Button type="submit" variant="cta" size="cta-sm" disabled={submitting}>
          {#if submitting}<Spinner />{/if}
          Save changes
        </Button>
      </div>
    </div>
  {/if}
</form>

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
          <Notice tone="alert">{inviteMessage}</Notice>
        {:else if invited}
          <Notice>
            {invited.email} can now sign in with an emailed code.
            {#if !invited.emailSent}
              The invite email couldn't be sent. Let them know directly.
            {/if}
          </Notice>
        {/if}
        <Button type="submit" variant="cta" size="cta-sm" disabled={submitting}>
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
