<script lang="ts">
  import { signupPath } from '$lib/guest-links';
  import { REDEMPTION_LABELS, redeemsOnline } from '$lib/redemption';
  import { monogramLetter } from '$lib/monogram';
  import { DEFAULT_GUEST_ACCENT, GUEST_PAPER } from '$lib/guest-accent';
  import type { SubmitFunction } from '@sveltejs/kit';
  import type { Attachment } from 'svelte/attachments';
  import { enhance } from '$app/forms';
  import Seo from '$lib/components/seo.svelte';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import SettingsSection from '$lib/components/dashboard/settings-section.svelte';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Card from '$lib/components/ui/card';
  import * as Field from '$lib/components/ui/field';
  import { Badge } from '$lib/components/ui/badge';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import CornerUpLeftIcon from '@lucide/svelte/icons/corner-up-left';
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
  import ImageUpIcon from '@lucide/svelte/icons/image-up';
  import PhoneIcon from '@lucide/svelte/icons/phone';
  import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let uploading = $state(false);
  let removing = $state(false);
  let removeOpen = $state(false);
  let savingOrdering = $state(false);
  let savingPhone = $state(false);
  let savingContact = $state(false);
  let savingAccent = $state(false);
  // Writable: the box owns what is typed, and a save's reloaded `data` replaces it.
  let orderingUrl = $derived(data.orderingUrl);
  let orderingPhone = $derived(data.orderingPhone);
  let contactEmail = $derived(data.contactEmail);
  // The swatch being looked at, which the preview follows before it is saved.
  let picked = $derived(data.accent ?? DEFAULT_GUEST_ACCENT);
  // The file waiting to be uploaded, named in the drop area.
  let chosen = $state<string | null>(null);

  let message = $derived(form && 'message' in form ? form.message : null);
  let saved = $derived(
    form && 'uploaded' in form
      ? 'Logo updated.'
      : form && 'removed' in form
        ? 'Logo removed.'
        : null
  );
  // Each card has its own slots: an ordering-site failure in the logo card would read as a failed upload.
  let orderingMessage = $derived(form && 'orderingMessage' in form ? form.orderingMessage : null);
  let orderingSaved = $derived(form && 'orderingSaved' in form ? 'Ordering site updated.' : null);
  let phoneMessage = $derived(form && 'phoneMessage' in form ? form.phoneMessage : null);
  let phoneSaved = $derived(
    form && 'phoneSaved' in form
      ? form.cleared
        ? 'Phone number removed. Offer links no longer offer a call.'
        : 'Phone number saved. Guests see a Call to order button beside Order online.'
      : null
  );
  let contactMessage = $derived(form && 'contactMessage' in form ? form.contactMessage : null);
  let contactSaved = $derived(
    form && 'contactSaved' in form
      ? form.cleared
        ? 'Reply address removed. Guests who reply now reach nobody.'
        : `Replies now go to ${data.contactEmail}.`
      : null
  );
  let accentMessage = $derived(form && 'accentMessage' in form ? form.accentMessage : null);
  let accentSaved = $derived(
    form && 'accentSaved' in form ? 'Saved. Your guest pages and emails use it from now on.' : null
  );

  // Read from the saved value, not the box: the warning is about what is happening now.
  let repliesLand = $derived(data.contactEmail !== '');

  let inStoreOnly = $derived(!redeemsOnline(data.redemption));
  // The admin form's own labels, so one vocabulary names the mode everywhere.
  let redemptionLabel = $derived(REDEMPTION_LABELS[data.redemption].toLowerCase());
  let accent = $derived(data.accents.find((a) => a.key === picked) ?? data.accents[0]);
  let unsavedInk = $derived(picked !== (data.accent ?? DEFAULT_GUEST_ACCENT));
  // The email's own fill for the saved ink; the swatch's measured fill for one not saved yet.
  let emailFill = $derived(unsavedInk ? { fill: accent.fill, onFill: accent.onFill } : data.email);

  /** Busy flags for a form; `update` re-runs the load, so `data` holds what was stored. */
  function saving(set: (busy: boolean) => void): SubmitFunction {
    return () => {
      set(true);
      return async ({ update }) => {
        await update({ reset: false });
        set(false);
      };
    };
  }

  // A submit inside `AlertDialog.Action` does not dismiss the dialog, so it is closed here.
  function track(which: 'upload' | 'remove'): SubmitFunction {
    return () => {
      if (which === 'upload') uploading = true;
      else {
        removing = true;
        removeOpen = false;
      }
      return async ({ result, update }) => {
        uploading = false;
        removing = false;
        if (result.type === 'success') chosen = null;
        await update({ reset: result.type === 'success' });
      };
    };
  }

  // A refusal takes focus where it appears, so it is read out and the owner is taken to it.
  const focusOnShow: Attachment<HTMLElement> = (element) => element.focus();
</script>

<!-- What a card's last save came to: the refusal, or what changed. -->
{#snippet outcome(failure: string | null | undefined, success: string | null)}
  {#if failure}
    <Alert.Root variant="destructive" tabindex={-1} {@attach focusOnShow}>
      <CircleAlertIcon />
      <Alert.Description>{failure}</Alert.Description>
    </Alert.Root>
  {:else if success}
    <Alert.Root role="status">
      <CircleCheckIcon />
      <Alert.Description>{success}</Alert.Description>
    </Alert.Root>
  {/if}
{/snippet}

<Seo title="Settings" description="Your restaurant's ordering site and branding." noindex />

<!-- Every Save here is charcoal: nothing on this screen is its lit thing. -->
<div class="mx-auto flex w-full max-w-6xl flex-col px-4 pt-7 pb-14 sm:px-6 sm:pb-20">
  <SettingsSection id="ordering-site" title={inStoreOnly ? 'Offer links' : 'Ordering site'}>
    {#snippet intro()}
      {#if data.redemption === 'online'}
        Where the link in every offer sends a guest who taps it: welcome gifts, reminders, birthday
        treats and one-time campaigns, unless the offer carries a link of its own. Add a phone
        number and the link opens a page instead, with Order online beside Call to order.
      {:else if inStoreOnly}
        Every offer link opens a page where the guest taps Redeem in store in front of your staff.
        No ordering site is needed.
      {:else}
        Every offer link opens a page with a door per way to order: online, by phone if you add a
        number, or redeem in store in front of your staff. The online door sends guests here.
      {/if}
    {/snippet}

    <!-- `hidden`, not `{#if}`: the section keeps its id for the console's checklist link. -->
    <Card.Root class={['gap-0', inStoreOnly && 'hidden']}>
      <Card.Content class="flex flex-col gap-4">
        {@render outcome(orderingMessage, orderingSaved)}

        <!-- Stated, not offered: the mode changes what every link already in inboxes does. -->
        <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Badge variant="muted" class="whitespace-normal">Guests redeem: {redemptionLabel}</Badge>
          <p class="text-caption text-muted-foreground">
            Set by CustomersFly.
            <a href="/contact" class="font-medium text-primary-ink underline underline-offset-2">
              Ask us
            </a>
            to change it.
          </p>
        </div>

        <form
          method="post"
          action="?/saveOrderingUrl"
          use:enhance={saving((busy) => (savingOrdering = busy))}
          class="flex flex-col gap-4"
        >
          <Field.Field>
            <!-- The saved site opens from the label row; the box is where its address is said. -->
            <div class="flex items-center justify-between gap-3">
              <Field.FieldLabel for="orderingUrl">Ordering site link</Field.FieldLabel>
              {#if data.orderingUrl}
                <a
                  href={data.orderingUrl}
                  target="_blank"
                  rel="noreferrer"
                  class="flex items-center gap-1 text-caption font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                >
                  Open
                  <ArrowUpRightIcon class="size-4" aria-hidden="true" />
                  <span class="sr-only">your ordering site (opens in a new tab)</span>
                </a>
              {/if}
            </div>
            <Input
              id="orderingUrl"
              name="orderingUrl"
              type="url"
              bind:value={orderingUrl}
              required
            />
            <Field.FieldDescription>
              A full address, like https://order.yourrestaurant.com.
            </Field.FieldDescription>
          </Field.Field>
          <div>
            <Button type="submit" variant="cta-charcoal" size="cta-sm" pending={savingOrdering}>
              {#if savingOrdering}<Spinner data-icon="inline-start" />{/if}
              Save ordering site
            </Button>
          </div>
        </form>

        <!-- Its own form, so saving the site never clears the number, or the reverse. -->
        <form
          method="post"
          action="?/saveOrderingPhone"
          use:enhance={saving((busy) => (savingPhone = busy))}
          class="flex flex-col gap-4 border-t border-muted pt-6"
        >
          {@render outcome(phoneMessage, phoneSaved)}
          <Field.Field>
            <div class="flex items-center justify-between gap-3">
              <Field.FieldLabel for="orderingPhone">
                Phone for orders <span class="font-normal text-muted-foreground">(optional)</span>
              </Field.FieldLabel>
              {#if data.orderingPhone}
                <span
                  class="flex items-center gap-1 text-caption font-medium text-muted-foreground"
                >
                  <PhoneIcon class="size-4" aria-hidden="true" />
                  Call to order is on
                </span>
              {/if}
            </div>
            <Input
              id="orderingPhone"
              name="orderingPhone"
              type="tel"
              autocomplete="tel"
              bind:value={orderingPhone}
              placeholder="e.g. (617) 555-0142"
              aria-invalid={phoneMessage ? true : undefined}
              class="sm:max-w-xs"
            />
            <Field.FieldDescription>
              Guests get a Call to order button beside Order online, and we count the taps. Leave it
              empty for no phone door.
            </Field.FieldDescription>
          </Field.Field>
          <div>
            <Button type="submit" variant="cta-charcoal" size="cta-sm" pending={savingPhone}>
              {#if savingPhone}<Spinner data-icon="inline-start" />{/if}
              Save phone number
            </Button>
          </div>
        </form>
      </Card.Content>
    </Card.Root>
  </SettingsSection>

  <SettingsSection id="guest-replies" title="Guest replies">
    {#snippet intro()}
      What happens when a guest hits reply on any of your emails, from welcome offers to one-time
      campaigns. Each goes out under your restaurant’s name, from an address that receives nothing.
      Texts come from a number we share, so this is for email only.
    {/snippet}

    <div class="flex flex-col gap-4">
      <Card.Root class="gap-0">
        <Card.Content class="flex flex-col gap-4">
          {@render outcome(contactMessage, contactSaved)}

          <div class="flex flex-col gap-2 rounded-xl bg-muted px-4 py-3.5 text-sm">
            <p class="flex flex-wrap items-baseline gap-x-2">
              <span class="text-muted-foreground">From:</span>
              <span class="font-mono break-all">
                {data.restaurant.name} &lt;{data.sendingAddress}&gt;
              </span>
            </p>
            <p class="flex flex-wrap items-baseline gap-x-2">
              <span class="text-muted-foreground">Reply to:</span>
              {#if repliesLand}
                <span class="font-mono break-all">{data.contactEmail}</span>
              {:else}
                <span class="flex items-center gap-1.5 font-medium text-destructive">
                  <TriangleAlertIcon class="size-3.5 shrink-0" aria-hidden="true" />
                  Nobody: replies are lost
                </span>
              {/if}
            </p>
          </div>

          <form
            method="post"
            action="?/saveContactEmail"
            use:enhance={saving((busy) => (savingContact = busy))}
            class="flex flex-col gap-4"
          >
            <Field.Field>
              <Field.FieldLabel for="contactEmail">Reply-to address</Field.FieldLabel>
              <Input
                id="contactEmail"
                name="contactEmail"
                type="email"
                autocomplete="email"
                bind:value={contactEmail}
                placeholder="e.g. hello@yourrestaurant.com"
              />
              <Field.FieldDescription>
                An inbox someone actually reads. A guest replying to an offer is a guest with a
                question. Leave it empty and replies go nowhere.
              </Field.FieldDescription>
            </Field.Field>
            <div>
              <Button type="submit" variant="cta-charcoal" size="cta-sm" pending={savingContact}>
                {#if savingContact}<Spinner data-icon="inline-start" />{/if}
                Save reply address
              </Button>
            </div>
          </form>
        </Card.Content>
      </Card.Root>

      <!-- Outside the card, and `status`: this is the standing state, not a save's outcome. -->
      {#if !repliesLand}
        <Alert.Root variant="destructive" role="status">
          <CornerUpLeftIcon />
          <Alert.Title>Nothing catches a reply</Alert.Title>
          <Alert.Description>
            A guest who hits reply on their welcome offer (to ask about a table, an allergy, or the
            offer itself) is writing to an address nobody reads. Their message is not bounced back
            to them either, so they are left waiting on an answer that will never come.
          </Alert.Description>
        </Alert.Root>
      {/if}
    </div>
  </SettingsSection>

  <!-- Swatches, not a colour picker: each ink is measured for AA on the guest cream.
       `guest-ink` stays the section's id; `logo-section` is kept on the logo's form. -->
  <SettingsSection id="guest-ink" title="Your look">
    {#snippet intro()}
      The ink and logo your guest pages and emails are printed with. Eight inks, each measured to
      read well on the cream; without a logo, guests see your initial.
    {/snippet}

    <div class="grid gap-4 xl:grid-cols-[minmax(0,1fr)_18.75rem] xl:items-start">
      <Card.Root class="gap-0">
        <Card.Content class="flex flex-col gap-6">
          <form
            method="post"
            action="?/saveAccent"
            use:enhance={saving((busy) => (savingAccent = busy))}
            class="flex flex-col gap-4"
          >
            {@render outcome(accentMessage, accentSaved)}
            <fieldset class="flex flex-col gap-3">
              <legend class="mb-3 text-sm font-medium">Ink</legend>
              <div class="grid grid-cols-4 gap-1.5 sm:gap-2">
                {#each data.accents as option (option.key)}
                  <label
                    class="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-transparent px-1 py-3 text-center focus-ring-within hover:bg-muted/60 has-checked:border-foreground has-checked:bg-muted"
                  >
                    <input
                      type="radio"
                      name="accent"
                      value={option.key}
                      bind:group={picked}
                      class="sr-only"
                    />
                    <span
                      class="flex size-11 shrink-0 items-center justify-center rounded-full font-display text-lg sm:size-13 sm:text-xl"
                      style:background-color={option.fill}
                      style:color={option.onFill}
                      aria-hidden="true"
                    >
                      {monogramLetter(data.restaurant.name)}
                    </span>
                    <span class="text-caption font-medium">{option.label}</span>
                  </label>
                {/each}
              </div>
            </fieldset>
            <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
              <Button type="submit" variant="cta-charcoal" size="cta-sm" pending={savingAccent}>
                {#if savingAccent}<Spinner data-icon="inline-start" />{/if}
                Save ink
              </Button>
              {#if unsavedInk}
                <p class="text-caption text-muted-foreground">
                  The preview shows {accent.label}. Save to use it.
                </p>
              {/if}
            </div>
          </form>

          <form
            id="logo-section"
            method="post"
            action="?/uploadLogo"
            enctype="multipart/form-data"
            use:enhance={track('upload')}
            class="flex flex-col gap-4 border-t border-muted pt-6"
          >
            {@render outcome(message, saved)}
            <Field.Field>
              <Field.FieldLabel id="logo-label" for="logo">Logo</Field.FieldLabel>
              <!-- The real file input, inside its label: the whole area opens the picker,
                   by pointer or by keyboard. -->
              <label
                for="logo"
                class="flex cursor-pointer items-center gap-4 rounded-xl border-2 border-dashed border-input p-4 focus-ring-within transition-colors hover:bg-muted/60"
              >
                <span class="flex size-16 shrink-0 items-center justify-center">
                  <BrandMark
                    name={data.restaurant.name}
                    logoKey={data.restaurant.logoKey}
                    size="md"
                    framed={false}
                  />
                </span>
                <span class="flex min-w-0 flex-col gap-1">
                  <span id="logo-chosen" class="flex items-center gap-2 text-sm font-bold">
                    <ImageUpIcon class="size-4 shrink-0" aria-hidden="true" />
                    {#if chosen}
                      <span class="truncate">{chosen}</span>
                    {:else}
                      {data.restaurant.logoKey ? 'Choose a new logo' : 'Choose a logo'}
                    {/if}
                  </span>
                  <span
                    id="logo-hint"
                    class="text-caption leading-snug text-pretty text-muted-foreground"
                  >
                    PNG, JPEG or WebP, up to 2&nbsp;MB. A square mark or a wide wordmark, shown at a
                    fixed height and never cropped.
                  </span>
                </span>
                <input
                  id="logo"
                  name="logo"
                  type="file"
                  accept={data.logoAccept}
                  required
                  class="sr-only"
                  aria-labelledby="logo-label"
                  aria-describedby="logo-chosen logo-hint"
                  onchange={(event) => (chosen = event.currentTarget.files?.[0]?.name ?? null)}
                />
              </label>
            </Field.Field>
            <div class="flex flex-wrap items-center gap-2">
              <Button
                type="submit"
                variant="cta-charcoal"
                size="cta-sm"
                disabled={!chosen}
                pending={uploading || removing}
              >
                {#if uploading}<Spinner data-icon="inline-start" />{/if}
                {data.restaurant.logoKey ? 'Replace logo' : 'Upload logo'}
              </Button>

              {#if data.restaurant.logoKey}
                <!-- The form lives inside the portalled content, outside any form around the dialog. -->
                <AlertDialog.Root bind:open={removeOpen}>
                  <AlertDialog.Trigger>
                    {#snippet child({ props })}
                      <Button
                        {...props}
                        variant="cta-outline"
                        size="cta-sm"
                        pending={uploading || removing}
                      >
                        {#if removing}<Spinner data-icon="inline-start" />{/if}
                        Remove logo
                      </Button>
                    {/snippet}
                  </AlertDialog.Trigger>
                  <AlertDialog.Content>
                    <AlertDialog.Header>
                      <AlertDialog.Title>Remove the logo?</AlertDialog.Title>
                      <AlertDialog.Description>
                        The file is deleted and there is no undo. Your signup page and new emails
                        show your restaurant’s initial instead, and emails already sent show a blank
                        where the logo was.
                      </AlertDialog.Description>
                    </AlertDialog.Header>
                    <AlertDialog.Footer>
                      <AlertDialog.Cancel variant="cta-outline" size="cta-sm"
                        >Keep it</AlertDialog.Cancel
                      >
                      <form method="post" action="?/removeLogo" use:enhance={track('remove')}>
                        <AlertDialog.Action
                          type="submit"
                          variant="destructive"
                          size="cta-sm"
                          class="font-bold"
                        >
                          Remove logo
                        </AlertDialog.Action>
                      </form>
                    </AlertDialog.Footer>
                  </AlertDialog.Content>
                </AlertDialog.Root>
              {/if}
            </div>
          </form>
        </Card.Content>
      </Card.Root>

      <!-- One preview, in the swatch being looked at: the mark the guest gets, both places. -->
      <Card.Root class="gap-3">
        <Card.Header>
          <Card.Title level={3}>Where it appears</Card.Title>
        </Card.Header>
        <Card.Content class="flex flex-col gap-3">
          <!-- The signup page's masthead on the guest paper: a printed object, so it keeps
               the literal cream palette in both modes, and the filled disc in the ink, as
               `guest-masthead` prints it. -->
          <div
            class="flex flex-col items-center gap-2 rounded-xl p-4.5 text-center"
            style:background-color={GUEST_PAPER.background}
            style:color={GUEST_PAPER.foreground}
            style:--primary={accent.fill}
            style:--primary-foreground={accent.onFill}
          >
            <BrandMark
              name={data.restaurant.name}
              logoKey={data.restaurant.logoKey}
              size="md"
              tone="filled"
              framed={false}
            />
            <p class="mt-1 font-display text-lg">{data.restaurant.name}</p>
            <p class="text-caption" style:color={GUEST_PAPER['muted-foreground']}>
              Your signup page
            </p>
          </div>

          <!-- The email's own masthead in its own palette: an inbox has no dark mode. -->
          <div
            class="flex flex-col items-center gap-2 rounded-xl border p-4.5 text-center"
            style:background-color={data.email.card}
            style:border-color={data.email.hairline}
            style:color={data.email.text}
            style:--primary={emailFill.fill}
            style:--primary-foreground={emailFill.onFill}
          >
            <BrandMark
              name={data.restaurant.name}
              logoKey={data.restaurant.logoKey}
              size="xs"
              tone="filled"
              framed={false}
            />
            <p class="font-display text-lg">{data.restaurant.name}</p>
            <span class="h-1 w-12 rounded-full bg-primary" aria-hidden="true"></span>
            <div class="mt-1 flex flex-col items-center gap-1.5" aria-hidden="true">
              {#each ['w-24', 'w-32', 'w-20'] as width (width)}
                <span
                  class="h-1.5 rounded-full {width}"
                  style:background-color={data.email.hairline}
                ></span>
              {/each}
            </div>
            <p class="text-caption" style:color={data.email.muted}>Every guest email</p>
          </div>

          <Button
            href={signupPath(data.restaurant.slug)}
            target="_blank"
            rel="noreferrer"
            variant="cta-outline"
            size="cta-sm"
          >
            See the real signup page
            <ArrowUpRightIcon />
            <span class="sr-only">(opens in a new tab)</span>
          </Button>
        </Card.Content>
      </Card.Root>
    </div>
  </SettingsSection>
</div>
