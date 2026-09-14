<script lang="ts">
  import { untrack } from 'svelte';
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import Seo from '$lib/components/seo.svelte';
  import RestaurantFields from '$lib/components/admin/restaurant-fields.svelte';
  import SetupGaps from '$lib/components/admin/setup-gaps.svelte';
  import SignupPreview from '$lib/components/admin/signup-preview.svelte';
  import { RESTAURANT_SECTIONS } from '$lib/components/admin/restaurant-form-sections';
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
  import RadioTowerIcon from '@lucide/svelte/icons/radio-tower';
  import UsersIcon from '@lucide/svelte/icons/users';
  import type { SetupCheckKey } from '$lib/server/setup-state';
  import { cn } from '$lib/utils';
  import type { ActionData, PageData } from './$types';

  /**
   * A restaurant's overview — which is, in practice, its settings page.
   *
   * It holds the four things an admin *does* to a restaurant: finish its
   * setup, edit what its guests are shown, decide who at the restaurant can
   * see the results, and decide whether it sends at all. The doors to its
   * other pages are the band's rail above, where a door belongs; **do not put
   * navigation cards back on this page** (decisions.md §44).
   *
   * The settings themselves used to be one card holding eleven fields in a
   * single column, with the two decision panels stacked in a 20rem rail beside
   * it. That shape had the page's longest thing and its shortest ones fighting
   * for the same screenful: the form ran several viewports deep with its only
   * Save at the very bottom, and the two panels an admin actually came for sat
   * at the top of a column that was empty for the rest of the scroll.
   *
   * So the form is divided into the four groups it always was underneath
   * (`restaurant-form-sections.ts`, shared with the create form so the two
   * cannot disagree about which group a field is in), a rail down the left
   * says where you are in it and jumps between sections, and the Save follows
   * the scroll — it announces itself only when there is something unsaved, so
   * an admin who came to read is not being asked to act.
   *
   * The record counts stay, as counts: they are how you tell a restaurant that
   * is working from one that is merely configured, and a number is a reason to
   * click where a heading is not.
   */
  let { data, form }: { data: PageData; form: ActionData } = $props();

  let submitting = $state(false);
  let pauseDialogOpen = $state(false);
  let inviteOpen = $state(false);
  // The owner whose removal is being confirmed; null closes the dialog. One
  // dialog for the whole list rather than one per row, keyed by the row.
  let removing: { id: string; email: string } | null = $state(null);
  const justCreated = page.url.searchParams.has('created');

  let formEl = $state<HTMLFormElement | null>(null);
  /** The logo picked but not yet saved — it has no key for the preview yet. */
  let logoFile = $state<File | null>(null);

  // Seeded from the saved restaurant once, then owned by the form: re-deriving
  // would wipe an in-progress edit every time the page data refreshed. untrack
  // states that intent rather than leaving it to be inferred.
  let values = $state(untrack(() => saved()));

  /** The stored restaurant, in the shape the form edits it in. */
  function saved() {
    return {
      name: data.restaurant.name,
      slug: data.restaurant.slug,
      offerDescription: data.restaurant.offerDescription,
      welcomePromoCode: data.restaurant.welcomePromoCode,
      redemption: data.restaurant.redemption,
      orderingUrl: data.restaurant.orderingUrl ?? '',
      timezone: data.restaurant.timezone,
      contactEmail: data.restaurant.contactEmail ?? '',
      googleReviewUrl: data.restaurant.googleReviewUrl ?? '',
      googlePlaceId: data.restaurant.googlePlaceId ?? '',
      address: data.restaurant.address ?? ''
    };
  }

  /**
   * Whether anything on this form differs from what is stored.
   *
   * Compared through the same normalisations `parseRestaurantForm` applies —
   * a trim on everything, upper on the promo code, lower on the contact email —
   * because otherwise a save would come back and leave the bar claiming there
   * were still unsaved changes, having just saved them. The slug is left out:
   * the edit form shows it and never submits it.
   */
  let dirty = $derived.by(() => {
    const stored = saved();
    return (
      logoFile !== null ||
      values.name.trim() !== stored.name ||
      values.offerDescription.trim() !== stored.offerDescription ||
      values.welcomePromoCode.trim().toUpperCase() !== stored.welcomePromoCode ||
      values.redemption !== stored.redemption ||
      values.orderingUrl.trim() !== stored.orderingUrl ||
      values.timezone.trim() !== stored.timezone ||
      values.contactEmail.trim().toLowerCase() !== stored.contactEmail ||
      values.googleReviewUrl.trim() !== stored.googleReviewUrl ||
      values.googlePlaceId.trim() !== stored.googlePlaceId ||
      values.address.trim() !== stored.address
    );
  });

  function discard() {
    values = saved();
    logoFile = null;
    // The file input holds its selection in the DOM, not in `values`, so
    // resetting the state alone would leave a file staged for the next save.
    const input = formEl?.querySelector<HTMLInputElement>('#logo');
    if (input) input.value = '';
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

  /**
   * The section of this page that repairs each setup gap.
   *
   * Here rather than beside the copy in `setup-state.ts`, because it is a fact
   * about this page's layout and not about the rule: the same checks are drawn
   * on the restaurant list, where none of these anchors exist.
   */
  const SETUP_TARGETS: Partial<Record<SetupCheckKey, string>> = {
    'ordering-url': '#offer',
    address: '#identity',
    'review-link': '#contact',
    'contact-email': '#contact',
    owner: '#access'
  };

  /**
   * The rail: the form's four sections, then the two decisions that are not
   * part of the form and cannot be — each runs its own action, and a form
   * cannot be nested inside another.
   */
  let railItems = $derived([
    ...RESTAURANT_SECTIONS.map((section) => ({
      id: section.id as string,
      label: section.label,
      icon: section.icon
    })),
    { id: 'access', label: 'Owner access', icon: KeyRoundIcon },
    { id: 'sending', label: 'Sending', icon: RadioTowerIcon }
  ]);

  let activeSection = $state('identity');

  /**
   * Which section the reader is in, from the sections themselves rather than
   * from the URL hash — a hash only changes when a rail link is clicked, and
   * most of the movement on this page is scrolling.
   *
   * The observer is only a cue to recompute: it fires as sections cross the
   * viewport's edges, and the answer is then read off all of them at once,
   * which is the only way to be right when two are on screen together.
   */
  $effect(() => {
    const sections = Array.from(document.querySelectorAll<HTMLElement>('[data-settings-section]'));
    if (sections.length === 0) return;

    function recompute() {
      let current = sections[0].id;
      for (const section of sections) {
        if (section.getBoundingClientRect().top <= 140) current = section.id;
      }
      activeSection = current;
    }

    const observer = new IntersectionObserver(recompute, {
      threshold: [0, 1],
      rootMargin: '-120px 0px -55% 0px'
    });
    for (const section of sections) observer.observe(section);
    return () => observer.disconnect();
  });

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
   * The settings form's own callback. It clears the staged logo on a success,
   * because the file has been uploaded and the page's `logoKey` now names it —
   * left set, the preview would keep drawing from the local file and the bar
   * would keep insisting there were unsaved changes.
   */
  function trackSave() {
    submitting = true;
    return async ({
      result,
      update
    }: {
      result: { type: string };
      update: (opts?: { reset?: boolean }) => Promise<void>;
    }) => {
      submitting = false;
      await update({ reset: false });
      if (result.type === 'success') {
        logoFile = null;
        const input = formEl?.querySelector<HTMLInputElement>('#logo');
        if (input) input.value = '';
      }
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
      Invite the owner from the Owner access panel below, then open QR &amp; print to get the table
      card made.
    </Alert.Description>
  </Alert.Root>
{/if}

<!-- Only the outcome that outlives the dialog. A successful invite is already
     visible: the Owner access panel gains the owner, and Setup loses its gap, on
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
      {#if form.email}{form.email} no longer has access to this restaurant.{:else}That owner was
        already removed.{/if}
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
        <span class="block text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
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
       squeezed into a 20rem rail is a list nobody finishes reading.

       It lists the settled checks alongside the outstanding ones, which the
       old panel did not: five items with two left is a state of provisioning,
       where the two alone is a complaint with no scale on it. And every
       outstanding one carries the way to fix it, which on this page is a jump
       to the section that holds the field. -->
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
        {#if data.setup.kind === 'demo'}
          The demo restaurant is exempt: its ordering link is deliberately our own, and CustomersFly
          really is the advertiser behind its emails.
        {:else}
          Each of these still works without the missing piece — it just quietly does less.
        {/if}
      </Card.Description>
    </Card.Header>
    <Card.Content>
      {#if data.setup.kind === 'demo'}
        <SetupGaps state={data.setup} variant="full" />
      {:else}
        <!-- A bar rather than a ring: it sits directly above the list of the
             very items it counts, so each segment is *that* check rather than
             the count filled in from the left — a bar whose third segment was
             lit while the third row was outstanding would be answering a
             different question than the one it looks like it is answering.
             Decoration: the count beside the heading says the same in text and
             every segment's row is below it in words. -->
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
      {/if}
    </Card.Content>
  </Card.Root>
{/if}

<div class="grid gap-6 lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-8">
  <!-- The rail. It does not navigate anywhere — every section is on this page —
       so it is a table of contents, and its job is to say how much of the page
       there is and where in it you are. Hidden below `lg`, where the sections
       are already one column and a second column of links would only push them
       further down. -->
  <nav aria-label="Settings sections" class="hidden lg:block">
    <ul class="sticky top-6 flex flex-col gap-0.5">
      {#each railItems as item (item.id)}
        {@const Icon = item.icon}
        {@const current = activeSection === item.id}
        <li>
          <a
            href="#{item.id}"
            aria-current={current ? 'true' : undefined}
            class={cn(
              'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors',
              current
                ? 'bg-muted font-medium text-foreground'
                : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
            )}
          >
            <Icon class={cn('size-4 shrink-0', current && 'text-primary-ink')} />
            <span class="truncate">{item.label}</span>
          </a>
        </li>
      {/each}
    </ul>
  </nav>

  <div class="flex min-w-0 flex-col gap-6">
    <form
      method="post"
      action="?/save"
      enctype="multipart/form-data"
      bind:this={formEl}
      use:enhance={trackSave}
      class="flex flex-col gap-6"
    >
      {#each RESTAURANT_SECTIONS as section (section.id)}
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
              {#if section.id === 'brand'}
                <!-- The one section whose whole effect is visual, so the fields
                     and what they change sit side by side. The preview is the
                     guest's own mark, drawn from the file the moment it is
                     picked — the only check that does not need a save first. -->
                <div class="grid gap-6 xl:grid-cols-[minmax(0,1fr)_15rem] xl:items-start">
                  <Field.FieldGroup>
                    <RestaurantFields
                      bind:values
                      section={section.id}
                      timezones={data.timezones}
                      placesEnabled={data.placesEnabled}
                      editingSlug
                      welcomeOfferCount={data.welcomeOfferCount}
                      currentLogoKey={data.restaurant.logoKey}
                      logoAccept={data.logoAccept}
                      onlogo={(file) => (logoFile = file)}
                    />
                  </Field.FieldGroup>
                  <SignupPreview
                    name={values.name}
                    slug={values.slug}
                    offerDescription={values.offerDescription}
                    welcomePromoCode={values.welcomePromoCode}
                    redemption={values.redemption}
                    orderingUrl={values.orderingUrl}
                    logoKey={data.restaurant.logoKey}
                    {logoFile}
                  />
                </div>
              {:else}
                <Field.FieldGroup>
                  <RestaurantFields
                    bind:values
                    section={section.id}
                    timezones={data.timezones}
                    placesEnabled={data.placesEnabled}
                    editingSlug
                    welcomeOfferCount={data.welcomeOfferCount}
                    currentLogoKey={data.restaurant.logoKey}
                    logoAccept={data.logoAccept}
                    onlogo={(file) => (logoFile = file)}
                  />
                </Field.FieldGroup>
              {/if}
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

      <!-- The Save, following the scroll. Four cards deep, a button at the
           bottom is a button an admin has to go looking for after every edit —
           and one at the top is a button that claims there is something to
           save when there is not. This says which of the two it is. -->
      <div class="sticky bottom-4 z-20">
        <div
          class={cn(
            'flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 shadow-lg backdrop-blur',
            dirty ? 'border-primary/40 bg-card/95' : 'bg-card/90'
          )}
        >
          <p class="flex items-center gap-2 text-sm text-muted-foreground">
            {#if dirty}
              <span class="size-2 shrink-0 rounded-full bg-primary-ink" aria-hidden="true"></span>
              Unsaved changes
            {:else}
              <CircleCheckIcon class="size-4 shrink-0" />
              Everything here is saved
            {/if}
          </p>
          <div class="flex items-center gap-2">
            {#if dirty}
              <Button type="button" variant="ghost" size="sm" onclick={discard}>Discard</Button>
            {/if}
            <Button type="submit" disabled={submitting}>
              {#if submitting}<Spinner />{/if}
              Save changes
            </Button>
          </div>
        </div>
      </div>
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

    <!-- Last, and on its own: it is the only control on this page that changes
         what guests receive the moment it is clicked, rather than what they
         would receive next time. Sending, stated before it is switched — the
         heading used to be "Campaign" over a lone button, which named the
         machinery rather than the decision. -->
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
        They lose access to {data.restaurant.name} straight away — the dashboard, its campaigns and its
        settings. Their account stays, along with any other restaurant it holds, and inviting them again
        gives this one back.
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
        The signup page stays live and keeps recording guests, their consent and their offers — but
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
