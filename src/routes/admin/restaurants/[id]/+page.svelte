<script lang="ts">
  import { untrack } from 'svelte';
  import type { SubmitFunction } from '@sveltejs/kit';
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import { monogramLetter } from '$lib/monogram';
  import Seo from '$lib/components/seo.svelte';
  import RestaurantFields from '$lib/components/admin/restaurant-fields.svelte';
  import SetupGaps from '$lib/components/admin/setup-gaps.svelte';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Avatar from '$lib/components/ui/avatar';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import * as Dialog from '$lib/components/ui/dialog';
  import * as Field from '$lib/components/ui/field';
  import { Input } from '$lib/components/ui/input';
  import { Spinner } from '$lib/components/ui/spinner';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import MailPlusIcon from '@lucide/svelte/icons/mail-plus';
  import type { ActionData, PageData } from './$types';

  /**
   * A restaurant's overview: what setup still needs, who owns it, whether it
   * sends, and the provisioning facts. The owner's own fields are edited
   * through Owner view; the band above is the navigation.
   */
  let { data, form }: { data: PageData; form: ActionData } = $props();

  // The provisioning facts; the owner's fields have no section here.
  const SECTIONS = ['identity', 'offer', 'contact'] as const;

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
  let settled = $derived(
    data.setupChecks.length - (data.setup.kind === 'gaps' ? data.setup.gaps.length : 0)
  );

  let saving = $state(false);
  let pausing = $state(false);
  let inviting = $state(false);
  let pauseOpen = $state(false);
  let inviteOpen = $state(false);
  // The owner whose removal is being confirmed; null closes the dialog.
  let removing: { id: string; email: string } | null = $state(null);
  // Outlives `removing`, so the title does not empty while the dialog animates closed.
  let removingEmail = $state('');

  // An account made but its invite email not delivered: the one outcome the
  // admin still has to act on after the dialog closes.
  let unsentInvite = $derived(form && 'invited' in form && !form.emailSent ? form.email : null);

  const save: SubmitFunction = () => {
    saving = true;
    return async ({ result, update }) => {
      saving = false;
      await update({ reset: false });
      if (result.type === 'success') toast.success('Changes saved.');
    };
  };

  const togglePause: SubmitFunction = () => {
    pausing = true;
    pauseOpen = false;
    return async ({ update }) => {
      pausing = false;
      await update();
    };
  };

  const invite: SubmitFunction = () => {
    inviting = true;
    return async ({ result, update }) => {
      inviting = false;
      // A refusal renders inside the dialog, so only a success closes it.
      await update({ reset: result.type === 'success' });
      if (result.type === 'success' && result.data) {
        inviteOpen = false;
        if (result.data.emailSent) {
          toast.success(`${result.data.email} can now sign in with an emailed code.`);
        }
      }
    };
  };

  const remove: SubmitFunction = () => {
    removing = null;
    return async ({ result, update }) => {
      await update();
      if (result.type === 'success') {
        toast.success(
          result.data?.email
            ? `${result.data.email} no longer has access.`
            : 'That owner was already removed.'
        );
      } else if (result.type === 'failure') {
        toast.error(result.data?.removeMessage ?? "Couldn't remove that owner.");
      }
    };
  };
</script>

<Seo title={data.restaurant.name} description="Restaurant settings." noindex />

{#if unsentInvite}
  <Alert.Root variant="destructive" class="mb-5">
    <CircleAlertIcon />
    <Alert.Title>Invite email not sent</Alert.Title>
    <Alert.Description>
      {unsentInvite}'s account exists and they can sign in with an emailed code, but the invite
      could not be delivered. Let them know directly, or invite again to retry.
    </Alert.Description>
  </Alert.Root>
{/if}

<!-- Setup leads while it has gaps; without it, owner access and pausing sit side by side. -->
<div
  class={[
    'mb-5 grid items-start gap-4',
    data.setup.kind === 'gaps' ? 'lg:grid-cols-[1.4fr_1fr]' : 'md:grid-cols-2'
  ]}
>
  {#if data.setup.kind === 'gaps'}
    <Card.Root>
      <Card.Header>
        <Card.Title class="text-lg font-bold">Setup</Card.Title>
        <Card.Action>
          <Badge class="tabular-nums">{settled} of {data.setupChecks.length} done</Badge>
        </Card.Action>
      </Card.Header>
      <Card.Content>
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
      </Card.Content>
    </Card.Root>
  {/if}

  <div class={[data.setup.kind === 'gaps' ? 'flex flex-col gap-4' : 'contents']}>
    <Card.Root id="access" class="scroll-mt-24">
      <Card.Header>
        <Card.Title class="text-lg font-bold">Owner access</Card.Title>
        {#if !data.owners.length}
          <Card.Description>Nobody at the restaurant can see their results yet.</Card.Description>
        {/if}
      </Card.Header>
      <Card.Content class="flex flex-col gap-4">
        {#if data.owners.length}
          <ul class="flex flex-col divide-y divide-background">
            {#each data.owners as owner (owner.id)}
              <li class="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                <Avatar.Root aria-hidden="true">
                  <Avatar.Fallback>{monogramLetter(owner.name || owner.email)}</Avatar.Fallback>
                </Avatar.Root>
                <div class="min-w-0 flex-1">
                  {#if owner.name}<p class="truncate text-sm font-semibold">{owner.name}</p>{/if}
                  <p class="truncate text-[13px] text-muted-foreground">{owner.email}</p>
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
      </Card.Content>
    </Card.Root>

    <Card.Root>
      <Card.Header>
        <Card.Title class="text-lg font-bold">
          {paused ? 'Messages are paused' : 'Pause messages'}
        </Card.Title>
        <Card.Description>
          {paused
            ? 'The signup page still records guests, their consent and their offers, but nothing is sent.'
            : 'Stops every message while the signup page keeps recording guests.'}
        </Card.Description>
      </Card.Header>
      <Card.Content>
        {#if paused}
          <form method="post" action="?/togglePause" use:enhance={togglePause}>
            <Button type="submit" variant="cta-charcoal" size="cta-sm" disabled={pausing}>
              {#if pausing}<Spinner data-icon="inline-start" />{/if}
              Resume sending
            </Button>
          </form>
        {:else}
          <Button
            variant="cta-outline"
            size="cta-sm"
            disabled={pausing}
            onclick={() => (pauseOpen = true)}
          >
            Pause sending
          </Button>
        {/if}
      </Card.Content>
    </Card.Root>
  </div>
</div>

<form method="post" action="?/save" use:enhance={save}>
  <Card.Root>
    <Card.Header>
      <Card.Title class="text-lg font-bold">Restaurant</Card.Title>
      <Card.Description>The facts set at provisioning.</Card.Description>
    </Card.Header>
    <Card.Content>
      <!-- Keyed: the fields keep per-restaurant state (a Places match) that must not follow a switch. -->
      {#key data.restaurant.id}
        <Field.FieldGroup>
          {#each SECTIONS as section (section)}
            <RestaurantFields
              bind:values
              {section}
              mode="settings"
              timezones={data.timezones}
              placesEnabled={data.placesEnabled}
            />
          {/each}
        </Field.FieldGroup>
      {/key}
    </Card.Content>
  </Card.Root>

  {#if form && 'message' in form && form.message}
    <Alert.Root variant="destructive" class="mt-4">
      <CircleAlertIcon />
      <Alert.Description>{form.message}</Alert.Description>
    </Alert.Root>
  {/if}

  <!-- Follows the scroll, and only while there is something to save. -->
  {#if dirty}
    <Card.Root class="sticky bottom-4 z-20 mt-4">
      <Card.Content class="flex flex-wrap items-center justify-between gap-3">
        <p class="text-sm font-bold">Unsaved changes</p>
        <div class="flex items-center gap-2">
          <Button
            type="button"
            variant="cta-outline"
            size="cta-sm"
            onclick={() => Object.assign(values, saved())}
          >
            Discard
          </Button>
          <Button type="submit" variant="cta" size="cta-sm" disabled={saving}>
            {#if saving}<Spinner data-icon="inline-start" />{/if}
            Save changes
          </Button>
        </div>
      </Card.Content>
    </Card.Root>
  {/if}
</form>

<Dialog.Root bind:open={inviteOpen}>
  <Dialog.Content>
    <Dialog.Header>
      <Dialog.Title>Invite an owner</Dialog.Title>
      <Dialog.Description>
        We create their account and email them a link to sign in with an emailed code. An address
        that already owns somewhere gains {data.restaurant.name}.
      </Dialog.Description>
    </Dialog.Header>
    <!-- Inside the portalled content, so the submit button belongs to this form. -->
    <form method="post" action="?/inviteOwner" use:enhance={invite}>
      <Field.FieldGroup>
        <Field.Field>
          <Field.FieldLabel for="owner-name">Name</Field.FieldLabel>
          <Input id="owner-name" name="name" autocomplete="off" required />
        </Field.Field>
        <Field.Field>
          <Field.FieldLabel for="owner-email">Email</Field.FieldLabel>
          <Input id="owner-email" name="email" type="email" autocomplete="off" required />
        </Field.Field>
        {#if form && 'inviteMessage' in form}
          <Alert.Root variant="destructive">
            <CircleAlertIcon />
            <Alert.Description>{form.inviteMessage}</Alert.Description>
          </Alert.Root>
        {/if}
        <Button type="submit" variant="cta" size="cta-sm" disabled={inviting}>
          {#if inviting}<Spinner data-icon="inline-start" />{/if}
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
        They lose access to {data.restaurant.name} straight away. Their account stays, along with any
        other restaurant it holds, and inviting them again gives this one back.
      </AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
      <form method="post" action="?/removeOwner" use:enhance={remove}>
        <input type="hidden" name="userId" value={removing?.id ?? ''} />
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
        nothing is sent while paused: no welcome email or text, and no follow-ups.
      </AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
      <form method="post" action="?/togglePause" use:enhance={togglePause}>
        <AlertDialog.Action type="submit">Pause sending</AlertDialog.Action>
      </form>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
