<script lang="ts" module>
  import type { RemoteForm } from '$app/server';
  import type {
    RestaurantFormInput,
    RestaurantSettingsInput
  } from '#lib/server/restaurant-form.js';

  /**
   * The form's four field groups. The create page gathers them into steps and
   * the settings page shows the three it edits as sections, whose ids the
   * setup checklist links to.
   */
  export type RestaurantSectionId = 'identity' | 'offer' | 'brand' | 'contact';

  /** A field's `id` and `name`, which the create page's error summary links to. */
  export type RestaurantFieldId =
    | 'name'
    | 'slug'
    | 'timezone'
    | 'address'
    | 'redemption'
    | 'orderingUrl'
    | 'offerDescription'
    | 'welcomePromoCode'
    | 'logo'
    | 'contactEmail'
    | 'googleReviewUrl';

  export type RestaurantFieldErrors = Partial<Record<RestaurantFieldId, string>>;

  type CreateFields = RemoteForm<RestaurantFormInput, unknown>['fields'];

  /**
   * The remote form's fields, from either page: the provisioning facts always,
   * the owner's fields only from the create form, whose schema alone has them.
   */
  export type RestaurantFormFields = Pick<CreateFields, keyof RestaurantSettingsInput> &
    Partial<
      Pick<
        CreateFields,
        'slug' | 'orderingUrl' | 'offerDescription' | 'welcomePromoCode' | 'logo' | 'contactEmail'
      >
    >;
</script>

<script lang="ts">
  import { formatCount } from '#lib/format.js';
  import BrandMark from '#lib/components/guest/brand-mark.svelte';
  import { Button } from '#lib/components/ui/button/index.js';
  import { Input } from '#lib/components/ui/input/index.js';
  import { Textarea } from '#lib/components/ui/textarea/index.js';
  import * as Field from '#lib/components/ui/field/index.js';
  import * as NativeSelect from '#lib/components/ui/native-select/index.js';
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
  import { signupPath } from '#lib/guest-links.js';
  import { REDEMPTION_LABELS, REDEMPTION_MODES, modeOf, redeemsOnline } from '#lib/redemption.js';
  import { slugify } from '#lib/slugify.js';
  import type { PlaceDetails } from '#lib/server/places.js';
  import { bound } from '#lib/remote-forms.js';
  import PlaceSearch from './place-search.svelte';

  /** The owner-owned fields are optional: the settings page does not carry them. */
  interface Values {
    name: string;
    slug: string;
    redemption: string;
    timezone: string;
    googleReviewUrl: string;
    googlePlaceId: string;
    address: string;
    offerDescription?: string;
    welcomePromoCode?: string;
    orderingUrl?: string;
    contactEmail?: string;
  }

  // The restaurant form's fields, one `section` per instance, shared by the
  // create and settings pages. A caller must render every section its mode
  // edits: `googlePlaceId` is a hidden input inside `identity`, and a group
  // left out is a column submitted empty. Hints are one sentence each; the
  // reasons behind them are the handbook's "Create the restaurant" step.
  let {
    values = $bindable(),
    fields,
    section,
    mode = 'create',
    timezones,
    placesEnabled,
    logoAccept = '',
    onlogo,
    errors = {}
  }: {
    values: Values;
    /**
     * The remote form's fields. Each control spreads its field's `as()` for the
     * name the form reads it under; `values` stays the source of what is typed,
     * which the preview and the create page's own checks read.
     */
    fields: RestaurantFormFields;
    section: RestaurantSectionId;
    /** Settings shows the slug fixed and renders only the admin-owned fields. */
    mode?: 'create' | 'settings';
    timezones: string[];
    placesEnabled: boolean;
    logoAccept?: string;
    /** The file the admin just picked, or null when cleared, for the create page's preview. */
    onlogo?: (file: File | null) => void;
    /** Our own messages, one per field, shown under its control (the create page). */
    errors?: RestaurantFieldErrors;
  } = $props();

  let settings = $derived(mode === 'settings');
  // Whether the link has an online door, so the ordering site is required.
  let online = $derived(redeemsOnline(modeOf(values.redemption)));

  let matched = $state<PlaceDetails | null>(null);
  // Suppresses slug auto-suggestion once the admin types their own. Settings
  // never suggests one: the slug is fixed there.
  let slugTouched = false;

  // The picked logo, so its block shows it rather than going on saying "No logo yet".
  let logoFile = $state<File | null>(null);
  // Revoked when replaced or on teardown: an object URL pins the file in memory until it is.
  let logoSrc = $derived(logoFile ? URL.createObjectURL(logoFile) : null);
  $effect(() => {
    const url = logoSrc;
    if (url) return () => URL.revokeObjectURL(url);
  });

  function onNameInput() {
    if (settings || slugTouched) return;
    values.slug = slugify(values.name);
  }

  function applyPlace(details: PlaceDetails) {
    values.name = details.name;
    values.googlePlaceId = details.placeId;
    values.googleReviewUrl = details.reviewUrl;
    if (details.address) values.address = details.address;
    if (details.timeZone) values.timezone = details.timeZone;
    if (!settings && !slugTouched) values.slug = slugify(details.name);
    // A starting point, never an overwrite: the listing's website is usually the homepage.
    if (!settings && !values.orderingUrl && details.websiteUri) {
      values.orderingUrl = details.websiteUri;
    }
    matched = details;
  }
</script>

<!-- A field's own message, right under its control, only while there is one. -->
{#snippet problem(id: RestaurantFieldId)}
  {#if errors[id]}<Field.FieldError>{errors[id]}</Field.FieldError>{/if}
{/snippet}

{#snippet optional()}
  <span class="font-normal text-muted-foreground">(optional)</span>
{/snippet}

<!-- One of the owner's pages for this restaurant, which is where settings sends the rest. -->
{#snippet ownerLink(path: string, label: string)}
  <Button
    href="/dashboard/{values.slug}{path}"
    target="_blank"
    rel="noopener"
    variant="cta-outline"
    size="cta-sm"
  >
    {label}<span class="sr-only"> (opens in a new tab)</span>
    <ArrowUpRightIcon data-icon="inline-end" aria-hidden="true" />
  </Button>
{/snippet}

{#if section === 'identity'}
  <!-- The lookup leads the create form and follows the fields on settings, as a re-sync. -->
  {#if placesEnabled && !settings}
    <Field.Field>
      <Field.FieldLabel for="place-search">Find on Google</Field.FieldLabel>
      <PlaceSearch label="Search Google for the restaurant…" onselect={applyPlace} />
      <Field.FieldDescription>
        Fills in the name, address, review link and timezone, all still editable.
      </Field.FieldDescription>
    </Field.Field>
  {/if}

  {#if matched}
    <div class="rounded-xl bg-background px-3.5 py-2.5 text-sm">
      <p>Matched <span class="font-bold">{matched.name}</span>, {matched.address}</p>
      {#if matched.rating !== null && matched.userRatingCount !== null}
        <p class="text-muted-foreground">
          {matched.rating} stars from {formatCount(matched.userRatingCount)} Google reviews today
        </p>
      {/if}
    </div>
  {/if}

  <Field.Field>
    <Field.FieldLabel for="name">Restaurant name</Field.FieldLabel>
    <Input
      {...bound(fields.name.as('text'))}
      id="name"
      bind:value={values.name}
      oninput={onNameInput}
      required
      aria-invalid={errors.name ? true : undefined}
      class="sm:max-w-md"
    />
    {@render problem('name')}
  </Field.Field>

  <Field.Field>
    <Field.FieldLabel for="slug">Signup URL</Field.FieldLabel>
    {#if settings}
      <p id="slug" class="font-mono text-sm">{signupPath(values.slug)}</p>
      <Field.FieldDescription>
        Fixed after creation. The printed QR codes point here.
      </Field.FieldDescription>
    {:else}
      <div class="flex items-center gap-1 sm:max-w-md">
        <span class="text-sm text-muted-foreground">/</span>
        <Input
          {...bound(fields.slug?.as('text'))}
          id="slug"
          bind:value={values.slug}
          oninput={() => (slugTouched = true)}
          required
          autocapitalize="off"
          spellcheck={false}
          aria-invalid={errors.slug ? true : undefined}
          class="flex-1"
        />
        <span class="text-sm text-muted-foreground">/vip</span>
      </div>
      {@render problem('slug')}
      <Field.FieldDescription>
        Lowercase letters, numbers and hyphens, printed on every QR code and fixed for good.
      </Field.FieldDescription>
    {/if}
  </Field.Field>

  <Field.Field>
    <Field.FieldLabel for="timezone">Timezone</Field.FieldLabel>
    <Input
      {...bound(fields.timezone.as('text'))}
      id="timezone"
      list="timezones"
      bind:value={values.timezone}
      required
      aria-invalid={errors.timezone ? true : undefined}
      class="sm:max-w-xs"
    />
    <datalist id="timezones">
      {#each timezones as tz (tz)}
        <option value={tz}></option>
      {/each}
    </datalist>
    {@render problem('timezone')}
    <Field.FieldDescription>
      How every date and send time reads to this restaurant.
    </Field.FieldDescription>
  </Field.Field>

  <Field.Field>
    <Field.FieldLabel for="address">Postal address {@render optional()}</Field.FieldLabel>
    <Input
      {...bound(fields.address.as('text'))}
      id="address"
      bind:value={values.address}
      class="sm:max-w-md"
    />
    <Field.FieldDescription>
      Printed in every guest email’s footer, as the law requires; ours if left blank.
    </Field.FieldDescription>
  </Field.Field>

  {#if placesEnabled && settings}
    <Field.Field>
      <Field.FieldLabel for="place-search">Re-sync from Google</Field.FieldLabel>
      <PlaceSearch label="Search Google for the restaurant…" onselect={applyPlace} />
      <Field.FieldDescription>
        Refreshes the address, review link and timezone above; nothing changes until you save.
      </Field.FieldDescription>
    </Field.Field>
  {/if}

  <input {...fields.googlePlaceId.as('hidden', values.googlePlaceId)} />
{:else if section === 'offer'}
  <Field.Field>
    <Field.FieldLabel for="redemption">How guests use it</Field.FieldLabel>
    <NativeSelect.Root
      {...bound(fields.redemption.as('select'))}
      id="redemption"
      class="sm:max-w-md"
      bind:value={values.redemption}
    >
      {#each REDEMPTION_MODES as redemptionMode (redemptionMode)}
        <NativeSelect.Option value={redemptionMode}>
          {REDEMPTION_LABELS[redemptionMode]}
        </NativeSelect.Option>
      {/each}
    </NativeSelect.Root>
    <Field.FieldDescription>
      {#if values.redemption === 'online'}
        The link opens the ordering site directly, with nothing for staff to do.
      {:else if values.redemption === 'in-store'}
        The link opens a page where the guest taps <strong class="font-medium"
          >Redeem in store</strong
        > in front of staff; no ordering site needed.
      {:else}
        The link opens a page with both doors: order online, or redeem in store in front of staff.
      {/if}
      {#if settings}
        A change reaches every link already sent.
      {/if}
    </Field.FieldDescription>
  </Field.Field>

  {#if settings}
    <div class="rounded-xl bg-background p-4 text-sm">
      <p class="font-bold">Welcome offers, ordering site, reply-to address and logo</p>
      <p class="mt-1 text-caption leading-relaxed text-muted-foreground">
        Set here when the restaurant was created, and the owner’s from then on. Edit them where the
        owner does.
      </p>
      <div class="mt-2.5 flex flex-wrap gap-2">
        {@render ownerLink('/campaigns/automations/welcome', 'Welcome offers')}
        {@render ownerLink('/settings', 'Ordering site, reply-to and logo')}
      </div>
    </div>
  {:else}
    <Field.Field>
      <Field.FieldLabel for="orderingUrl">
        Ordering site
        {#if !online}{@render optional()}{/if}
      </Field.FieldLabel>
      <Input
        {...bound(fields.orderingUrl?.as('url'))}
        id="orderingUrl"
        type="url"
        inputmode="url"
        bind:value={values.orderingUrl}
        required={online}
        aria-invalid={errors.orderingUrl ? true : undefined}
      />
      {@render problem('orderingUrl')}
      <Field.FieldDescription>
        {#if !online}
          Nothing links here until the mode above has an online door.
        {:else}
          Where the online door sends guests: the general ordering page, not one item’s page.
        {/if}
      </Field.FieldDescription>
    </Field.Field>

    <Field.Field>
      <Field.FieldLabel for="offerDescription">Welcome offer</Field.FieldLabel>
      <Textarea
        {...bound(fields.offerDescription?.as('text'))}
        id="offerDescription"
        bind:value={values.offerDescription}
        rows={2}
        required
        aria-invalid={errors.offerDescription ? true : undefined}
        class="py-3"
      />
      {@render problem('offerDescription')}
      <Field.FieldDescription>
        Shown to guests exactly as written, such as “A free tiramisù on your next visit”, and reused
        by the <strong class="font-medium">birthday offer</strong>.
      </Field.FieldDescription>
    </Field.Field>

    <Field.Field>
      <Field.FieldLabel for="welcomePromoCode">
        Welcome promo code {@render optional()}
      </Field.FieldLabel>
      <Input
        {...bound(fields.welcomePromoCode?.as('text'))}
        id="welcomePromoCode"
        maxlength={16}
        placeholder="BOGOPIZZA"
        class="w-48 uppercase"
        autocapitalize="characters"
        spellcheck={false}
        aria-invalid={errors.welcomePromoCode ? true : undefined}
        bind:value={values.welcomePromoCode}
      />
      {@render problem('welcomePromoCode')}
      <Field.FieldDescription>
        {values.redemption === 'in-store'
          ? 'The code staff key into the till'
          : values.redemption === 'both'
            ? 'The code guests enter at checkout or staff key into the till'
            : 'The code guests enter at the ordering checkout'}, printed beside the offer; leave it
        empty to send the link alone.
      </Field.FieldDescription>
    </Field.Field>
  {/if}
{:else if section === 'brand' && !settings}
  <Field.Field>
    <Field.FieldLabel for="logo">Logo {@render optional()}</Field.FieldLabel>
    <!-- Wrapped on purpose: `Field` puts `w-full` on every direct child and would stretch the mark. -->
    <div class="flex items-center gap-3 rounded-xl bg-background p-4">
      {#if logoSrc && logoFile}
        <img
          src={logoSrc}
          alt=""
          class="size-12 shrink-0 rounded-xl bg-card object-contain p-1 ring-1 ring-border"
        />
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-bold">{logoFile.name}</p>
          <p class="mt-0.5 text-caption leading-relaxed text-muted-foreground">
            Uploaded when you create the restaurant.
          </p>
        </div>
      {:else}
        <BrandMark name={values.name} logoKey={null} size="md" class="ring-offset-0" />
        <div class="min-w-0 flex-1">
          <p class="text-sm font-bold">No logo yet</p>
          <p class="mt-0.5 text-caption leading-relaxed text-muted-foreground">
            Guests see this initial instead, on the signup page and in every email.
          </p>
        </div>
      {/if}
    </div>
    <!-- Only the name: the picked file is the browser's own, and the Input's `files`
         binding would otherwise be handed the form's copy of it. -->
    <Input
      name={fields.logo?.as('file').name}
      id="logo"
      type="file"
      accept={logoAccept}
      aria-invalid={errors.logo ? true : undefined}
      class="py-3"
      onchange={(event) => {
        logoFile = event.currentTarget.files?.[0] ?? null;
        onlogo?.(logoFile);
      }}
    />
    {@render problem('logo')}
    <Field.FieldDescription>PNG, JPEG or WebP, up to 2&nbsp;MB.</Field.FieldDescription>
  </Field.Field>
{:else if section === 'contact'}
  {#if !settings}
    <Field.Field>
      <Field.FieldLabel for="contactEmail">Reply-to address {@render optional()}</Field.FieldLabel>
      <Input
        {...bound(fields.contactEmail?.as('email'))}
        id="contactEmail"
        type="email"
        autocomplete="off"
        bind:value={values.contactEmail}
        aria-invalid={errors.contactEmail ? true : undefined}
        class="sm:max-w-md"
      />
      {@render problem('contactEmail')}
      <Field.FieldDescription>
        Where a guest’s reply to this restaurant’s emails lands; without it, replies reach nobody.
      </Field.FieldDescription>
    </Field.Field>
  {/if}

  <Field.Field>
    <Field.FieldLabel for="googleReviewUrl">
      Google review link {@render optional()}
    </Field.FieldLabel>
    <Input
      {...bound(fields.googleReviewUrl.as('url'))}
      id="googleReviewUrl"
      type="url"
      inputmode="url"
      bind:value={values.googleReviewUrl}
      aria-invalid={errors.googleReviewUrl ? true : undefined}
    />
    {@render problem('googleReviewUrl')}
    <Field.FieldDescription>Where the review request sends guests.</Field.FieldDescription>
  </Field.Field>
{/if}
