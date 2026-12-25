<script lang="ts">
  import { untrack } from 'svelte';
  import { page } from '$app/state';
  import { toast } from 'svelte-sonner';
  import { brand } from '#lib/brand.js';
  import { monogramLetter } from '#lib/monogram.js';
  import Seo from '#lib/components/seo.svelte';
  import { fieldIssues, fieldName, formIssue } from '#lib/components/admin/issues.js';
  import { reseed } from '#lib/components/admin/reseed.js';
  import RestaurantFields, {
    type RestaurantSectionId,
    type RestaurantValues,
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
  import {
    getOverview,
    inviteOwner,
    removeOwner,
    saveSettings,
    setPause,
  } from './restaurant.remote';

  /**
   * A restaurant's overview: what setup still needs, who owns it, whether it sends, and the
   * provisioning facts. The owner's own fields (reply-to, logo, offers) are theirs to edit.
   */
  const overview = $derived(await getOverview(page.params.id!));
  let r = $derived(overview.restaurant);

  const SECTIONS: readonly { id: RestaurantSectionId; title: string; blurb: string }[] = [
    {
      id: 'identity',
      title: 'The restaurant',
      blurb: 'Name, time zone and the address in every guest email’s footer.',
    },
    {
      id: 'ordering',
      title: 'How guests redeem',
      blurb: 'What an offer link opens, and the ordering site or phone behind it.',
    },
    { id: 'reviews', title: 'Reviews', blurb: 'The link a review request opens.' },
  ];

  /** The stored restaurant, in the shape the form edits it in. */
  function saved(): RestaurantValues {
    const { name, slug, timezone, address, googlePlaceId, googleReviewUrl, redemption } = r;
    return {
      name,
      slug,
      timezone,
      address,
      googlePlaceId,
      googleReviewUrl,
      redemption,
      orderingUrl: r.orderingUrl,
      orderingPhone: r.orderingPhone,
    };
  }

  // A derived string: a reload brings a new `r`, which would reseed what reads `r.id` itself.
  let id = $derived(r.id);
  // Reseeded for another restaurant, but not when this one reloads after a pause or an invite,
  // which would wipe an edit in progress. `$state` inside, so fields can bind to it.
  let values = $derived.by(() => {
    void id;
    const fresh = $state(untrack(saved));
    return fresh;
  });

  // Compared through the trim the server applies, or a save still reads as unsaved. The phone
  // is stored as E.164, so a reformatted number reads as a change until it is saved.
  let dirty = $derived.by(() => {
    const stored = saved();
    return (Object.keys(stored) as (keyof RestaurantValues)[]).some(
      (key) => (values[key] ?? '').trim() !== (stored[key] ?? ''),
    );
  });

  let settled = $derived(overview.setup?.filter((check) => !check.missing).length ?? 0);
  let gaps = $derived(overview.setup && settled < overview.setup.length);

  // Keyed to the restaurant: Kit keeps a form's result and issues for the whole visit.
  let forms = $derived({
    save: saveSettings.for(r.id),
    pause: setPause.for(r.id),
    invite: inviteOwner.for(r.id),
    remove: removeOwner.for(r.id),
  });

  // Another restaurant starts without this one's errors.
  let saveErrors: Record<string, string> = $derived.by(() => {
    void id;
    return {};
  });
  let pauseOpen = $state(false);
  let inviteOpen = $state(false);
  // The owner whose removal is being confirmed; null closes the dialog.
  let removing = $state<{ id: string; email: string } | null>(null);
  // Outlives `removing`, so the title does not empty while the dialog animates closed.
  let removingEmail = $state('');

  // An account made but its email not delivered: the one outcome still to act on.
  let unsentInvite = $derived(
    forms.invite.result && !forms.invite.result.emailSent ? forms.invite.result.email : null,
  );
  let inviteErrors = $derived(fieldIssues(forms.invite));
  let inviteIssue = $derived(formIssue(forms.invite));
</script>

<Seo title={r.name} description="Restaurant settings." noindex />

{#if unsentInvite}
  <Alert.Root variant="destructive" class="mb-5">
    <CircleAlertIcon />
    <Alert.Title>Invite email not sent</Alert.Title>
    <Alert.Description>
      {unsentInvite} can sign in with an emailed code, but the invite could not be delivered. Let
      them know directly, or invite again to retry.
    </Alert.Description>
  </Alert.Root>
{/if}

<!-- Setup leads while it has gaps; without them, owner access and pausing sit side by side. -->
<div class={['mb-5 grid gap-4', gaps ? 'items-start lg:grid-cols-[1.4fr_1fr]' : 'md:grid-cols-2']}>
  {#if gaps && overview.setup}
    <Card.Root class="gap-0 p-6">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <Card.Title>Setup</Card.Title>
        <Badge><span class="tabular-nums">{settled} of {overview.setup.length} done</span></Badge>
      </div>
      <p class="mt-1.5 text-caption leading-relaxed text-muted-foreground">
        Each of these still works without the missing piece. It just quietly does less.
      </p>
      <!-- Decoration: the count above and the rows below say the same in text. -->
      <div class="mt-4 h-2 overflow-hidden rounded-full bg-background" aria-hidden="true">
        <div
          class="h-full bg-foreground"
          style:width="{(settled / overview.setup.length) * 100}%"
        ></div>
      </div>
      <div class="mt-4">
        <SetupGaps
          checks={overview.setup}
          targets={{
            ordering: { href: '#orderingUrl' },
            address: { href: '#address' },
            'review-link': { href: '#googleReviewUrl' },
            'contact-email': { href: `/dashboard/${r.slug}/settings`, external: true },
            owner: { href: '#access' },
          }}
        />
      </div>
    </Card.Root>
  {/if}

  <div class={[gaps ? 'flex flex-col gap-4' : 'contents']}>
    <Card.Root id="access" class="gap-0 p-6">
      <Card.Title>Owner access</Card.Title>
      <p class="mt-1.5 text-caption leading-relaxed text-muted-foreground">
        {#if overview.owners.length}
          {overview.owners.length === 1 ? 'One owner sees' : `${overview.owners.length} owners see`}
          this restaurant’s dashboard and its campaigns.
        {:else}
          Nobody at the restaurant can see their results yet.
        {/if}
      </p>
      <div class="mt-4 flex flex-col gap-4">
        {#if overview.owners.length}
          <ul class="flex flex-col divide-y divide-background">
            {#each overview.owners as owner (owner.id)}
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
                  Remove<span class="sr-only">{` ${owner.email}`}</span>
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

    <!-- Last: the only control here that changes what guests receive the moment it is used. -->
    <Card.Root class="gap-0 p-6">
      <Card.Title>{r.paused ? 'Paused' : 'Sending'}</Card.Title>
      <p class="mt-1.5 text-caption leading-relaxed text-muted-foreground">
        {#if r.paused}
          The signup page still records guests, their consent and their offers, but no welcome
          message, no reminder and no review request goes out while this is set.
        {:else}
          Guests get their welcome offer as they sign up, and the follow-up automations run on
          schedule behind it.
        {/if}
        {#if r.isDemo}
          The demo is exempt from setup: its ordering link is deliberately our own, and {brand.name}
          really is the advertiser behind its emails.
        {/if}
      </p>
      <!-- One form for both directions; the dialog's confirm names it by id from its portal. -->
      <form
        {...forms.pause.enhance(async ({ submit }) => {
          pauseOpen = false;
          await submit();
        })}
        id="pause-form"
        class="mt-4"
      >
        <input {...forms.pause.fields.paused.as('hidden', String(!r.paused))} />
        {#if r.paused}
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

<form
  class="flex flex-col gap-4"
  novalidate
  {...forms.save.enhance(async (form) => {
    // Held: by the time the save answers, the page may show another restaurant's fields.
    const fields = values;
    const sent = { ...fields };
    if (await form.submit()) {
      if (form.result) reseed(fields, sent, form.result);
      if (fields === values) saveErrors = {};
      toast.success('Changes saved.');
    } else if (fields === values) {
      saveErrors = fieldIssues(form);
      const first = Object.keys(saveErrors)[0];
      if (first) document.getElementById(first)?.focus();
    }
  })}
>
  {#key r.id}
    {#each SECTIONS as section (section.id)}
      <Card.Root class="gap-0 p-6">
        <Card.Title>{section.title}</Card.Title>
        <p class="mt-1.5 max-w-prose text-caption leading-relaxed text-muted-foreground">
          {section.blurb}
        </p>
        <Field.FieldGroup class="mt-5">
          <RestaurantFields
            bind:values
            section={section.id}
            mode="settings"
            errors={saveErrors}
            timezones={overview.timezones}
            placesEnabled={overview.placesEnabled}
            named={(field) => fieldName(forms.save, field)}
          />
        </Field.FieldGroup>
      </Card.Root>
    {/each}
  {/key}

  <div class="rounded-3xl bg-card p-5 text-sm shadow-hard dark:shadow-none">
    <p class="font-bold">Reply-to address, logo and offers</p>
    <p class="mt-1 text-caption leading-relaxed text-muted-foreground">
      Set when the restaurant was created, and the owner’s from then on. Edit them where the owner
      does, in Owner view.
    </p>
  </div>

  {#if formIssue(forms.save)}
    <Alert.Root variant="destructive">
      <CircleAlertIcon />
      <Alert.Description>{formIssue(forms.save)}</Alert.Description>
    </Alert.Root>
  {/if}

  <!-- Follows the scroll, and only while there is something to save. -->
  {#if dirty}
    <div
      class="sticky bottom-0 z-20 flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-foreground py-3 pr-3 pl-5 text-background"
    >
      <p class="text-sm font-bold">Unsaved changes</p>
      <div class="flex items-center gap-2">
        <Button
          type="button"
          variant="cta-charcoal"
          size="cta-sm"
          onclick={() => {
            Object.assign(values, saved());
            saveErrors = {};
          }}
        >
          Discard
        </Button>
        <Button type="submit" variant="cta" size="cta-sm" pending={forms.save.pending > 0}>
          {#if forms.save.pending > 0}<Spinner data-icon="inline-start" />{/if}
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
      <Dialog.Title>Invite an owner to {r.name}</Dialog.Title>
      <Dialog.Description>
        We’ll create their account if they have none and email them where to sign in. There’s no
        password: they get a code by email each time.
      </Dialog.Description>
    </Dialog.Header>
    <form
      novalidate
      {...forms.invite.enhance(async ({ submit, element }) => {
        // A refusal renders inside the dialog, so only a success closes it.
        if (!(await submit()) || !forms.invite.result) return;
        element.reset();
        inviteOpen = false;
        if (forms.invite.result.emailSent) {
          toast.success(`${forms.invite.result.email} can now sign in with an emailed code.`);
        }
      })}
    >
      <Field.FieldGroup>
        <Field.Field>
          <Field.FieldLabel for="owner-name">Name</Field.FieldLabel>
          <Input
            id="owner-name"
            name={fieldName(forms.invite, 'name')}
            autocomplete="off"
            required
            aria-invalid={inviteErrors.name ? true : undefined}
          />
          <Field.FieldError errors={[{ message: inviteErrors.name }]} />
        </Field.Field>
        <Field.Field>
          <Field.FieldLabel for="owner-email">Email</Field.FieldLabel>
          <Input
            id="owner-email"
            name={fieldName(forms.invite, 'email')}
            type="email"
            autocomplete="off"
            required
            aria-invalid={inviteErrors.email ? true : undefined}
          />
          <Field.FieldError errors={[{ message: inviteErrors.email }]} />
        </Field.Field>
        {#if inviteIssue}
          <Alert.Root variant="destructive">
            <CircleAlertIcon />
            <Alert.Description>{inviteIssue}</Alert.Description>
          </Alert.Root>
        {/if}
        <Button type="submit" variant="cta" size="cta-sm" pending={forms.invite.pending > 0}>
          {#if forms.invite.pending > 0}<Spinner data-icon="inline-start" />{/if}
          Send the invite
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
        They lose access to {r.name} straight away. Their account stays, along with any other
        restaurant it holds, and inviting them again gives this one back.
      </AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
      <form
        {...forms.remove.enhance(async ({ submit }) => {
          removing = null;
          if (!(await submit())) {
            toast.error(formIssue(forms.remove) ?? 'That owner could not be removed. Try again.');
            return;
          }
          const email = forms.remove.result?.email;
          toast.success(
            email ? `${email} no longer has access.` : 'That owner was already removed.',
          );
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
      <AlertDialog.Title>Pause {r.name}?</AlertDialog.Title>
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
