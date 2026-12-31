<script lang="ts">
  import { untrack } from 'svelte';
  import { toast } from 'svelte-sonner';
  import { signupPath } from '#lib/guest-links.js';
  import { GUEST_ACCENTS, GUEST_PAPER, guestAccent } from '#lib/guest-accent.js';
  import { monogramLetter } from '#lib/monogram.js';
  import { REDEMPTION_LABELS, redeemsOnline } from '#lib/redemption.js';
  import Seo from '#lib/components/seo.svelte';
  import RestaurantMark from '#lib/components/restaurant-mark.svelte';
  import { fieldIssues, fieldName, formIssue } from '#lib/components/admin/issues.js';
  import { reseed } from '#lib/components/admin/reseed.js';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
  import { Badge } from '#lib/components/ui/badge/index.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import * as Field from '#lib/components/ui/field/index.js';
  import { Input } from '#lib/components/ui/input/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import ImageUpIcon from '@lucide/svelte/icons/image-up';
  import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
  import { getSettings, saveDetails, saveInk, saveLogo } from './settings.remote';
  import type { PageProps } from './$types';

  /**
   * The owner's own settings: how guests order and where their replies go (one form, so
   * saving one field never clears another), then the ink and logo guests see. The mode and
   * every provisioning fact are the operator's.
   */
  let { data }: PageProps = $props();

  let r = $derived(data.restaurant);
  const settings = $derived(await getSettings(data.restaurant.slug));

  // Keyed to the restaurant: the switcher reuses this page, and a form keeps its result for the visit.
  let forms = $derived({
    details: saveDetails.for(r.slug),
    ink: saveInk.for(r.slug),
    logo: saveLogo.for(r.slug),
  });

  const saved = () => ({
    orderingUrl: settings.orderingUrl,
    orderingPhone: settings.orderingPhone,
    contactEmail: settings.contactEmail,
  });
  // From `settings`, not `data`, so it changes together with the values seeded below. A derived
  // string: a refresh brings new objects, which would reseed what reads their slug itself.
  let slug = $derived(settings.slug);
  // Reseeded for another restaurant, not on every refresh, which would wipe an edit in progress.
  let values = $derived.by(() => {
    void slug;
    const fresh = $state(untrack(saved));
    return fresh;
  });
  let dirty = $derived.by(() => {
    const stored = saved();
    return (Object.keys(stored) as (keyof typeof stored)[]).some(
      (key) => values[key].trim() !== stored[key],
    );
  });
  // Another restaurant starts without this one's errors.
  let detailErrors: Record<string, string> = $derived.by(() => {
    void slug;
    return {};
  });

  let online = $derived(redeemsOnline(settings.redemption));
  // Required while it is the only way to order; the server holds the same rule.
  let urlRequired = $derived(online && !values.orderingPhone.trim());
  let phoneRequired = $derived(online && !values.orderingUrl.trim());
  // From the saved value, not the box: the warning is about what happens now.
  let repliesLand = $derived(settings.contactEmail !== '');

  // The swatch being looked at, which the preview follows before it is saved.
  let picked = $derived(forms.ink.fields.accent.value() ?? settings.accent);
  let accent = $derived(guestAccent(picked));
  let unsavedInk = $derived(picked !== settings.accent);

  let removeOpen = $state(false);
  let chosen = $derived((forms.logo.fields.logo.value() as File | undefined)?.name ?? null);
  let logoBusy = $derived(forms.logo.pending > 0);
  let logoErrors = $derived(fieldIssues(forms.logo));
</script>

<Seo title="Settings" description="Your ordering link, reply address and look." noindex />

<!-- Every Save here is charcoal: nothing on this screen is its lit thing. -->
<div class="flex flex-col gap-6">
  <form
    novalidate
    class="flex flex-col gap-4"
    {...forms.details.enhance(async (form) => {
      // Held: by the time the save answers, the switcher may have put another restaurant here.
      const fields = values;
      const sent = { ...fields };
      if (await form.submit()) {
        // From what was stored (a typed phone comes back formatted), not from `settings`,
        // whose refresh can land after this.
        if (form.result) reseed(fields, sent, form.result);
        if (fields === values) detailErrors = {};
        toast.success('Changes saved.');
      } else if (fields === values) {
        detailErrors = fieldIssues(form);
        const first = Object.keys(detailErrors)[0];
        // Centred, so the fixed header never covers the field.
        const field = first ? document.getElementById(first) : null;
        field?.scrollIntoView({ block: 'center' });
        field?.focus({ preventScroll: true });
      }
    })}
  >
    <Card.Root class="gap-0 p-6">
      <Card.Title>How guests order</Card.Title>
      <p class="mt-1.5 max-w-prose text-caption leading-relaxed text-muted-foreground">
        {#if settings.redemption === 'online'}
          Where the link in every offer sends a guest, unless the gift carries a link of its own.
          Add a phone and guests also get a Call to order button. A restaurant that takes orders by
          phone alone keeps the number and leaves the site empty.
        {:else if !online}
          Every offer link opens a page where the guest taps Redeem in store in front of your staff.
          A site or phone entered here waits for a switch to a mode with an online door.
        {:else}
          Every offer link opens a page with a door per way to use the gift: online, by phone if you
          add a number, or in store in front of your staff.
        {/if}
      </p>
      <!-- Stated, not offered: the mode changes what every link already in inboxes does. -->
      <div class="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <Badge variant="muted" class="whitespace-normal">
          Guests redeem: {REDEMPTION_LABELS[settings.redemption].toLowerCase()}
        </Badge>
        <p class="text-caption text-muted-foreground">
          Set when your restaurant was added.
          <a href="/contact" class="font-medium text-primary-ink underline underline-offset-2">
            Ask us
          </a>
          to change it.
        </p>
      </div>
      <Field.FieldGroup class="mt-5">
        <Field.Field data-invalid={detailErrors.orderingUrl ? true : undefined}>
          <div class="flex items-center justify-between gap-3">
            <Field.FieldLabel for="orderingUrl">
              Ordering site link
              {#if !urlRequired}
                <span class="font-normal text-muted-foreground">(optional)</span>
              {/if}
            </Field.FieldLabel>
            {#if settings.orderingUrl}
              <a
                href={settings.orderingUrl}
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
            name={fieldName(forms.details, 'orderingUrl')}
            type="url"
            id="orderingUrl"
            bind:value={values.orderingUrl}
            placeholder="https://order.yourrestaurant.com"
            required={urlRequired}
            aria-invalid={detailErrors.orderingUrl ? true : undefined}
          />
          <Field.FieldDescription>
            A full address, with https:// at the start.
            {#if online && values.orderingPhone.trim()}
              Leave it empty to take orders by phone alone.
            {/if}
          </Field.FieldDescription>
          {#if detailErrors.orderingUrl}
            <Field.FieldError>
              {detailErrors.orderingUrl}
            </Field.FieldError>
          {/if}
        </Field.Field>

        <Field.Field data-invalid={detailErrors.orderingPhone ? true : undefined}>
          <!-- Wraps as a whole: the badge drops below rather than squeezing the label. -->
          <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
            <Field.FieldLabel for="orderingPhone" class="w-auto">
              Phone for orders
              {#if !phoneRequired}
                <span class="font-normal text-muted-foreground">(optional)</span>
              {/if}
            </Field.FieldLabel>
            {#if settings.orderingPhone && online}
              <Badge variant="muted">Call to order is on</Badge>
            {/if}
          </div>
          <Input
            name={fieldName(forms.details, 'orderingPhone')}
            type="tel"
            id="orderingPhone"
            bind:value={values.orderingPhone}
            autocomplete="tel"
            placeholder="(617) 555-0142"
            class="sm:max-w-xs"
            required={phoneRequired}
            aria-invalid={detailErrors.orderingPhone ? true : undefined}
          />
          <Field.FieldDescription>
            {#if !online}
              Nothing dials it while gifts are redeemed in store only.
            {:else}
              Guests get a Call to order button, and the taps are counted. Leave it empty for no
              phone door.
            {/if}
          </Field.FieldDescription>
          {#if detailErrors.orderingPhone}
            <Field.FieldError>
              {detailErrors.orderingPhone}
            </Field.FieldError>
          {/if}
        </Field.Field>
      </Field.FieldGroup>
    </Card.Root>

    <Card.Root class="gap-0 p-6">
      <Card.Title>Guest replies</Card.Title>
      <p class="mt-1.5 max-w-prose text-caption leading-relaxed text-muted-foreground">
        What happens when a guest hits reply on any of your emails. Each goes out under your
        restaurant’s name from an address that receives nothing. Texts come from a shared number, so
        this is for email only.
      </p>
      <!-- The From line only: the reply-to is the field below, so it is not said twice. -->
      {#if settings.sendingAddress || !repliesLand}
        <div class="mt-4 flex flex-col gap-2 rounded-xl bg-muted px-4 py-3.5 text-sm">
          {#if settings.sendingAddress}
            <p class="flex flex-wrap items-baseline gap-x-2">
              <span class="text-muted-foreground">From:</span>
              <span class="font-mono break-all">{r.name} &lt;{settings.sendingAddress}&gt;</span>
            </p>
          {/if}
          {#if !repliesLand}
            <p class="flex items-center gap-1.5 font-medium text-destructive">
              <TriangleAlertIcon class="size-3.5 shrink-0" aria-hidden="true" />
              Replies are lost until you add an address below.
            </p>
          {/if}
        </div>
      {/if}
      <Field.FieldGroup class="mt-5">
        <Field.Field data-invalid={detailErrors.contactEmail ? true : undefined}>
          <Field.FieldLabel for="contactEmail">Reply-to address</Field.FieldLabel>
          <Input
            name={fieldName(forms.details, 'contactEmail')}
            type="email"
            id="contactEmail"
            bind:value={values.contactEmail}
            autocomplete="email"
            placeholder="hello@yourrestaurant.com"
            aria-invalid={detailErrors.contactEmail ? true : undefined}
          />
          <Field.FieldDescription>
            An inbox someone reads: a guest replying to an offer is a guest with a question. Leave
            it empty and replies go nowhere.
          </Field.FieldDescription>
          {#if detailErrors.contactEmail}
            <Field.FieldError>
              {detailErrors.contactEmail}
            </Field.FieldError>
          {/if}
        </Field.Field>
      </Field.FieldGroup>
    </Card.Root>

    {#if formIssue(forms.details)}
      <Alert.Root variant="destructive">
        <CircleAlertIcon />
        <Alert.Description>{formIssue(forms.details)}</Alert.Description>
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
              detailErrors = {};
            }}
          >
            Discard
          </Button>
          <Button
            type="submit"
            variant="cta-inverse"
            size="cta-sm"
            pending={forms.details.pending > 0}
          >
            {#if forms.details.pending > 0}<Spinner data-icon="inline-start" />{/if}
            Save changes
          </Button>
        </div>
      </div>
    {/if}
  </form>

  <!-- Swatches, not a colour picker: each ink is measured for AA on the guest cream. -->
  <div class="grid gap-4 xl:grid-cols-[minmax(0,1fr)_18.75rem] xl:items-start">
    <Card.Root class="gap-0 p-6">
      <Card.Title>Your look</Card.Title>
      <p class="mt-1.5 max-w-prose text-caption leading-relaxed text-muted-foreground">
        The ink and logo your guest pages and emails are printed with. Without a logo, guests see
        your initial.
      </p>

      <form
        class="mt-5 flex flex-col gap-4"
        {...forms.ink.enhance(async ({ submit }) => {
          if (await submit()) toast.success('Ink saved. Your guest pages and emails use it now.');
          else
            toast.error(fieldIssues(forms.ink).accent ?? 'The ink could not be saved. Try again.');
        })}
      >
        <Field.FieldSet>
          <Field.FieldLegend variant="label">Ink</Field.FieldLegend>
          <div class="grid grid-cols-4 gap-1.5 sm:gap-2">
            {#each GUEST_ACCENTS as option (option.key)}
              <label
                class="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-transparent px-1 py-3 text-center focus-ring-within hover:bg-muted/60 has-checked:border-foreground has-checked:bg-muted"
              >
                <input
                  {...forms.ink.fields.accent.as(
                    'radio',
                    option.key,
                    option.key === settings.accent,
                  )}
                  class="sr-only"
                />
                <span
                  class="flex size-11 shrink-0 items-center justify-center rounded-full font-display text-lg sm:size-13 sm:text-xl"
                  style:background-color={option.fill}
                  style:color={option.onFill}
                  aria-hidden="true"
                >
                  {monogramLetter(r.name)}
                </span>
                <span class="text-caption font-medium">{option.label}</span>
              </label>
            {/each}
          </div>
        </Field.FieldSet>
        <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button
            type="submit"
            variant="cta-charcoal"
            size="cta-sm"
            pending={forms.ink.pending > 0}
          >
            {#if forms.ink.pending > 0}<Spinner data-icon="inline-start" />{/if}
            Save ink
          </Button>
          {#if unsavedInk}
            <p class="text-caption text-muted-foreground">
              The preview shows {accent.label}. Save to use it.
            </p>
          {/if}
        </div>
      </form>

      <!-- Upload and removal are one form, told apart by the button that sent it. The removal
           button sits in the portalled dialog and names the form by id. -->
      <form
        id="logo-form"
        enctype="multipart/form-data"
        class="mt-6 flex flex-col gap-4 border-t border-muted pt-6"
        {...forms.logo.enhance(async ({ submit, element }) => {
          removeOpen = false;
          if (await submit()) {
            element.reset();
            toast.success(forms.logo.result?.removed ? 'Logo removed.' : 'Logo updated.');
          }
        })}
      >
        <Field.Field data-invalid={logoErrors.logo ? true : undefined}>
          <Field.FieldLabel id="logo-label" for="logo">Logo</Field.FieldLabel>
          <!-- The real file input, inside its label: the whole area opens the picker. -->
          <label
            for="logo"
            class="flex cursor-pointer items-center gap-4 rounded-xl border-2 border-dashed border-input p-4 focus-ring-within transition-colors hover:bg-muted/60"
          >
            <RestaurantMark name={r.name} logoKey={r.logoKey} size="md" />
            <span class="flex min-w-0 flex-col gap-1">
              <span id="logo-chosen" class="flex items-center gap-2 text-sm font-bold">
                <ImageUpIcon class="size-4 shrink-0" aria-hidden="true" />
                <span class="truncate">
                  {chosen ?? (r.logoKey ? 'Choose a new logo' : 'Choose a logo')}
                </span>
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
              {...forms.logo.fields.logo.as('file')}
              id="logo"
              accept="image/png,image/jpeg,image/webp"
              class="sr-only"
              aria-labelledby="logo-label"
              aria-describedby="logo-chosen logo-hint{logoErrors.logo ? ' logo-error' : ''}"
              aria-invalid={logoErrors.logo ? true : undefined}
            />
          </label>
          <Field.FieldError id="logo-error" errors={[{ message: logoErrors.logo }]} />
        </Field.Field>
        {#if formIssue(forms.logo)}
          <Alert.Root variant="destructive">
            <CircleAlertIcon />
            <Alert.Description>{formIssue(forms.logo)}</Alert.Description>
          </Alert.Root>
        {/if}
        <div class="flex flex-wrap items-center gap-2">
          <Button
            {...forms.logo.fields.action.as('submit', 'upload')}
            variant="cta-charcoal"
            size="cta-sm"
            disabled={!chosen}
            pending={logoBusy}
          >
            {#if logoBusy}<Spinner data-icon="inline-start" />{/if}
            {r.logoKey ? 'Replace logo' : 'Upload logo'}
          </Button>
          {#if r.logoKey}
            <Button
              type="button"
              variant="cta-outline"
              size="cta-sm"
              disabled={logoBusy}
              onclick={() => (removeOpen = true)}
            >
              Remove logo
            </Button>
          {/if}
        </div>
      </form>
    </Card.Root>

    <!-- The signup page's masthead on the guest paper: a printed object, so it keeps the
         literal cream palette in both modes, in the swatch being looked at. -->
    <Card.Root class="gap-3 p-6">
      <Card.Title level={3}>Where it appears</Card.Title>
      <div
        class="flex flex-col items-center gap-2.5 rounded-xl p-5 text-center"
        style:background-color={GUEST_PAPER.background}
        style:color={GUEST_PAPER.foreground}
        aria-label="Preview of your signup page in {accent.label}"
        role="img"
      >
        {#if r.logoKey}
          <img src="/logos/{r.logoKey}" alt="" class="block h-12 w-auto max-w-36" />
        {:else}
          <span
            class="flex size-12 items-center justify-center rounded-full font-display text-xl"
            style:background-color={accent.fill}
            style:color={accent.onFill}
          >
            {monogramLetter(r.name)}
          </span>
        {/if}
        <p class="font-display text-lg">{r.name}</p>
        <p class="text-caption font-bold" style:color={accent.ink}>Join the VIP club</p>
        <span
          class="mt-1 rounded-xl px-4 py-2 text-caption font-bold"
          style:background-color={accent.fill}
          style:color={accent.onFill}
        >
          Claim my welcome gift
        </span>
      </div>
      <Button
        href={signupPath(r.slug)}
        target="_blank"
        rel="noreferrer"
        variant="cta-outline"
        size="cta-sm"
      >
        See the real signup page
        <ArrowUpRightIcon data-icon="inline-end" aria-hidden="true" />
        <span class="sr-only">(opens in a new tab)</span>
      </Button>
    </Card.Root>
  </div>
</div>

<AlertDialog.Root bind:open={removeOpen}>
  <AlertDialog.Content>
    <AlertDialog.Header>
      <AlertDialog.Title>Remove the logo?</AlertDialog.Title>
      <AlertDialog.Description>
        The file is deleted and there is no undo. Your signup page and new emails show your
        restaurant’s initial instead.
      </AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Cancel>Keep it</AlertDialog.Cancel>
      <AlertDialog.Action
        {...forms.logo.fields.action.as('submit', 'remove')}
        form="logo-form"
        variant="destructive"
      >
        Remove logo
      </AlertDialog.Action>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
