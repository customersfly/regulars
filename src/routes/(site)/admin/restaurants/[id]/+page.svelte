<script lang="ts">
  import { untrack } from 'svelte';
  import { enhance, type SubmitFunction } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import { monogramLetter } from '#lib/monogram.js';
  import { formIssue } from '#lib/remote-forms.js';
  import Seo from '#lib/components/seo.svelte';
  import RestaurantFields, {
    type RestaurantSectionId
  } from '#lib/components/admin/restaurant-fields.svelte';
  import SetupGaps from '#lib/components/admin/setup-gaps.svelte';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
  import * as Avatar from '#lib/components/ui/avatar/index.js';
  import { Badge } from '#lib/components/ui/badge/index.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import * as Dialog from '#lib/components/ui/dialog/index.js';
  import * as Field from '#lib/components/ui/field/index.js';
  import { Input } from '#lib/components/ui/input/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import MailPlusIcon from '@lucide/svelte/icons/mail-plus';
  import { inviteOwner, removeOwner, togglePause } from './restaurant.remote';
  import type { ActionData, PageData } from './$types';

  /**
   * A restaurant's overview: what setup still needs, who owns it, whether it
   * sends, and the provisioning facts. The owner's own fields are edited
   * through Owner view; the band above is the navigation.
   */
  let { data, form }: { data: PageData; form: ActionData } = $props();

  // The provisioning facts, one card each; the owner's fields have no section here.
  const SECTIONS: readonly { id: RestaurantSectionId; title: string; blurb: string }[] = [
    {
      id: 'identity',
      title: 'The restaurant',
      blurb: 'Name, timezone and the address in every guest email’s footer.'
    },
    {
      id: 'offer',
      title: 'How guests redeem',
      blurb: 'What an offer link opens. Set by us, not the owner.'
    },
    {
      id: 'contact',
      title: 'Reviews',
      blurb: 'Without a review link, no review request is sent.'
    }
  ];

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

  // Reseeded when the switcher opens another restaurant (SvelteKit reuses this
  // component), but not when the same one reloads after a pause or an invite,
  // which would wipe an edit in progress. `$state` inside, so fields can bind to it.
  let values = $derived.by(() => {
    void data.restaurant.id;
    const fresh = $state(untrack(saved));
    return fresh;
  });

  // Compared through the trim the server applies, or a save still reads as unsaved.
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

  let paused = $derived(data.restaurant.pausedAt !== null);
  let isDemo = $derived(data.setup.kind === 'demo');
  let settled = $derived(
    data.setupChecks.length - (data.setup.kind === 'gaps' ? data.setup.gaps.length : 0)
  );

  // Keyed to the restaurant: Kit keeps a form's result and issues for the
  // whole visit, and the switcher reuses this page.
  let forms = $derived({
    pause: togglePause.for(data.restaurant.id),
    invite: inviteOwner.for(data.restaurant.id),
    remove: removeOwner.for(data.restaurant.id)
  });

  let saving = $state(false);
  let pauseOpen = $state(false);
  let inviteOpen = $state(false);
  // The owner whose removal is being confirmed; null closes the dialog.
  let removing: { id: string; email: string } | null = $state(null);
  // Outlives `removing`, so the title does not empty while the dialog animates closed.
  let removingEmail = $state('');

  // An account made but its invite email not delivered: the one outcome the
  // admin still has to act on after the dialog closes.
  let unsentInvite = $derived(
    forms.invite.result && !forms.invite.result.emailSent ? forms.invite.result.email : null
  );
  let inviteIssue = $derived(formIssue(forms.invite));

  const save: SubmitFunction = () => {
    saving = true;
    return async ({ result, update }) => {
      saving = false;
      await update({ reset: false });
      if (result.type === 'success') toast.success('Changes saved.');
    };
  };

  // The confirmation closes as the submit lands.
  async function submitPause({ submit }: { submit: () => Promise<boolean> }) {
    pauseOpen = false;
    await submit();
  }
</script>

<Seo title={data.restaurant.name} description="Restaurant settings." noindex />

{#if unsentInvite}
  <Alert.Root variant="destructive" class="mb-5">
    <CircleAlertIcon />
    <Alert.Title>Invite email not sent</Alert.Title>
    <Alert.Description>
      {unsentInvite}’s account exists and they can sign in with an emailed code, but the invite
      could not be delivered. Let them know directly, or invite again to retry.
    </Alert.Description>
  </Alert.Root>
{/if}

<!-- Setup leads while it has gaps; without it, owner access and pausing sit side by side. -->
<div
  class={[
    'mb-5 grid gap-4',
    // Side by side, the two cards share a height; beside setup, they stack at their own.
    data.setup.kind === 'gaps' ? 'items-start lg:grid-cols-[1.4fr_1fr]' : 'md:grid-cols-2'
  ]}
>
  {#if data.setup.kind === 'gaps'}
    <Card.Root class="gap-0 p-6">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <Card.Title>Setup</Card.Title>
        <Badge><span class="tabular-nums">{settled} of {data.setupChecks.length} done</span></Badge>
      </div>
      <p class="mt-1.5 text-caption leading-relaxed text-muted-foreground">
        Each of these still works without the missing piece. It just quietly does less.
      </p>

      <!-- Decoration: the count above and the rows below say the same in text. -->
      <div class="mt-4 h-2 overflow-hidden rounded-full bg-background" aria-hidden="true">
        <div
          class="h-full bg-foreground transition-[width] duration-500"
          style:width="{(settled / data.setupChecks.length) * 100}%"
        ></div>
      </div>

      <div class="mt-4">
        <SetupGaps
          checks={data.setupChecks}
          gaps={data.setup.gaps}
          targets={{
            'ordering-url': {
              href: `/dashboard/${data.restaurant.slug}/settings#ordering-site`,
              external: true
            },
            address: { href: '#address' },
            'review-link': { href: '#googleReviewUrl' },
            'contact-email': {
              href: `/dashboard/${data.restaurant.slug}/settings#guest-replies`,
              external: true
            },
            owner: { href: '#access' }
          }}
        />
      </div>
    </Card.Root>
  {/if}

  <div class={[data.setup.kind === 'gaps' ? 'flex flex-col gap-4' : 'contents']}>
    <Card.Root id="access" class="gap-0 p-6">
      <Card.Title>Owner access</Card.Title>
      <p class="mt-1.5 text-caption leading-relaxed text-muted-foreground">
        {#if data.owners.length}
          {data.owners.length === 1 ? 'One owner sees' : `${data.owners.length} owners see`} this restaurant’s
          dashboard, its campaigns and these settings.
        {:else}
          Nobody at the restaurant can see their results yet.
        {/if}
      </p>
      <div class="mt-4 flex flex-col gap-4">
        {#if data.owners.length}
          <ul class="flex flex-col divide-y divide-background">
            {#each data.owners as owner (owner.id)}
              <li class="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                <Avatar.Root aria-hidden="true" class="size-9 after:hidden">
                  <Avatar.Fallback class="bg-background font-display text-foreground">
                    {monogramLetter(owner.name || owner.email)}
                  </Avatar.Fallback>
                </Avatar.Root>
                <div class="min-w-0 flex-1">
                  {#if owner.name}<p class="truncate text-sm font-semibold">{owner.name}</p>{/if}
                  <p class="truncate text-caption text-muted-foreground">{owner.email}</p>
                </div>
                <Button
                  variant="cta-outline"
                  size="cta-sm"
                  onclick={() => {
                    removing = { id: owner.id, email: owner.email };
                    removingEmail = owner.email;
                  }}
                >
                  Remove<span class="sr-only"> {owner.email}</span>
                </Button>
              </li>
            {/each}
          </ul>
        {/if}
        <Button
          variant="cta-charcoal"
          size="cta-sm"
          class="self-start"
          onclick={() => (inviteOpen = true)}
        >
          <MailPlusIcon data-icon="inline-start" />
          Invite owner
        </Button>
      </div>
    </Card.Root>

    <!-- Last: the only control here that changes what guests receive the moment it is clicked. -->
    <Card.Root id="sending" class="gap-0 p-6">
      <Card.Title>{paused ? 'Paused' : 'Sending'}</Card.Title>
      <p class="mt-1.5 text-caption leading-relaxed text-muted-foreground">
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
      <!-- One form for both directions: a remote form attaches to one element, and the
           dialog's confirm button names this one by id from inside the portalled content. -->
      <form {...forms.pause.enhance(submitPause)} id="pause-form" class="mt-4">
        <input {...forms.pause.fields.paused.as('hidden', String(!paused))} />
        {#if paused}
          <Button
            type="submit"
            variant="cta-charcoal"
            size="cta-sm"
            pending={forms.pause.pending > 0}
          >
            {#if forms.pause.pending > 0}<Spinner data-icon="inline-start" />{/if}
            Resume sending
          </Button>
        {:else}
          <Button
            type="button"
            variant="cta-outline"
            size="cta-sm"
            disabled={forms.pause.pending > 0}
            onclick={() => (pauseOpen = true)}
          >
            Pause sending
          </Button>
        {/if}
      </form>
    </Card.Root>
  </div>
</div>

<form method="post" action="?/save" use:enhance={save} class="flex flex-col gap-4">
  <!-- Keyed: the fields keep per-restaurant state (a Places match) that must not follow a switch. -->
  {#key data.restaurant.id}
    {#each SECTIONS as section (section.id)}
      <Card.Root id={section.id} class="gap-0 p-6">
        <Card.Title>{section.title}</Card.Title>
        <p class="mt-1.5 max-w-prose text-caption leading-relaxed text-muted-foreground">
          {section.blurb}
        </p>
        <Field.FieldGroup class="mt-5">
          <RestaurantFields
            bind:values
            section={section.id}
            mode="settings"
            timezones={data.timezones}
            placesEnabled={data.placesEnabled}
          />
        </Field.FieldGroup>
      </Card.Root>
    {/each}
  {/key}

  {#if form && 'message' in form && form.message}
    <Alert.Root variant="destructive">
      <CircleAlertIcon />
      <Alert.Description>{form.message}</Alert.Description>
    </Alert.Root>
  {/if}

  <!-- Follows the scroll, and only while there is something to save. -->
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
          variant="cta-outline"
          size="cta-sm"
          class="border-background/40 text-background hover:bg-background/10 dark:border-background/40 dark:hover:bg-background/10"
          onclick={() => Object.assign(values, saved())}
        >
          Discard
        </Button>
        <Button type="submit" variant="cta" size="cta-sm" pending={saving}>
          {#if saving}<Spinner data-icon="inline-start" />{/if}
          Save changes
        </Button>
      </div>
    </div>
  {/if}
</form>

<!-- Closing resets the form, so a refusal does not greet the next invite. -->
<Dialog.Root bind:open={inviteOpen} onOpenChange={(open) => !open && forms.invite.element?.reset()}>
  <Dialog.Content>
    <Dialog.Header>
      <Dialog.Title>Invite an owner to {data.restaurant.name}</Dialog.Title>
      <Dialog.Description>
        We’ll create their account and email them a link to sign in. There’s no password. They get a
        code by email each time. An address that already owns somewhere gains this restaurant rather
        than being refused.
      </Dialog.Description>
    </Dialog.Header>
    <!-- Inside the portalled content, so the submit button belongs to this form. -->
    <form
      {...forms.invite.enhance(async (invite) => {
        // A refusal renders inside the dialog, so only a success closes it.
        if (!(await invite.submit()) || !invite.result) return;
        invite.element.reset();
        inviteOpen = false;
        if (invite.result.emailSent) {
          toast.success(`${invite.result.email} can now sign in with an emailed code.`);
        }
      })}
    >
      <Field.FieldGroup>
        <Field.Field>
          <Field.FieldLabel for="owner-name">Name</Field.FieldLabel>
          <Input
            id="owner-name"
            {...forms.invite.fields.name.as('text')}
            autocomplete="off"
            required
          />
          <Field.FieldError errors={forms.invite.fields.name.issues()} />
        </Field.Field>
        <Field.Field>
          <Field.FieldLabel for="owner-email">Email</Field.FieldLabel>
          <Input
            id="owner-email"
            {...forms.invite.fields.email.as('email')}
            autocomplete="off"
            required
          />
          <Field.FieldError errors={forms.invite.fields.email.issues()} />
        </Field.Field>
        {#if inviteIssue}
          <Alert.Root variant="destructive">
            <CircleAlertIcon />
            <Alert.Description>{inviteIssue}</Alert.Description>
          </Alert.Root>
        {/if}
        <Button type="submit" variant="cta" size="cta-sm" pending={forms.invite.pending > 0}>
          {#if forms.invite.pending > 0}<Spinner data-icon="inline-start" />{/if}
          Create account and send invite
        </Button>
      </Field.FieldGroup>
    </form>
  </Dialog.Content>
</Dialog.Root>

<AlertDialog.Root open={removing !== null} onOpenChange={(open) => !open && (removing = null)}>
  <AlertDialog.Content>
    <AlertDialog.Header>
      <AlertDialog.Title>Remove {removingEmail}?</AlertDialog.Title>
      <AlertDialog.Description>
        They lose access to {data.restaurant.name} straight away: the dashboard, its campaigns and its
        settings. Their account stays, along with any other restaurant it holds, and inviting them again
        gives this one back.
      </AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
      <form
        {...forms.remove.enhance(async (remove) => {
          removing = null;
          if (await remove.submit()) {
            // No result after a redirect, which takes the page elsewhere.
            if (!remove.result) return;
            toast.success(
              'email' in remove.result
                ? `${remove.result.email} no longer has access.`
                : 'That owner was already removed.'
            );
          } else {
            toast.error(formIssue(remove) ?? 'Couldn’t remove that owner.');
          }
        })}
      >
        <input {...forms.remove.fields.userId.as('hidden', removing?.id ?? '')} />
        <AlertDialog.Action type="submit" variant="destructive">Remove owner</AlertDialog.Action>
      </form>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>

<AlertDialog.Root bind:open={pauseOpen}>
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
      <AlertDialog.Action type="submit" form="pause-form">Pause sending</AlertDialog.Action>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
