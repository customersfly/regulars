<script lang="ts" module>
  import type { RestaurantField } from '#lib/validation.js';

  /**
   * The form's field groups. The create page gathers them into steps; the settings page shows
   * the three it edits as cards.
   */
  export type RestaurantSectionId = 'identity' | 'ordering' | 'brand' | 'reviews';

  export type RestaurantFieldErrors = Partial<Record<RestaurantField, string>>;

  /** The values the fields bind. The create-only ones are absent on settings. */
  export interface RestaurantValues {
    name: string;
    slug: string;
    timezone: string;
    address: string;
    googlePlaceId: string;
    googleReviewUrl: string;
    redemption: string;
    orderingUrl: string;
    orderingPhone: string;
    offerDescription?: string;
    welcomePromoCode?: string;
    contactEmail?: string;
  }
</script>

<script lang="ts">
  import { fileSrc } from '#lib/attachments/file-src.js';
  import { formatCount } from '#lib/format.js';
  import { signupPath } from '#lib/guest-links.js';
  import {
    REDEMPTION_LABELS,
    REDEMPTION_MODES,
    redeemsOnline,
    type Redemption,
  } from '#lib/redemption.js';
  import { slugify } from '#lib/slugify.js';
  import RestaurantMark from '#lib/components/restaurant-mark.svelte';
  import * as Field from '#lib/components/ui/field/index.js';
  import { Input } from '#lib/components/ui/input/index.js';
  import * as NativeSelect from '#lib/components/ui/native-select/index.js';
  import { Textarea } from '#lib/components/ui/textarea/index.js';
  import ImageUpIcon from '@lucide/svelte/icons/image-up';
  import type { PlaceDetails } from '#lib/server/places.js';
  import PlaceSearch from './place-search.svelte';
  import TimezonePicker from './timezone-picker.svelte';

  /**
   * One section of the restaurant form, shared by the create and settings pages. Plain `name`d
   * controls, so a remote form reads them as it reads any field. A caller renders every section
   * its mode edits: `googlePlaceId` is a hidden input inside `identity`.
   */
  let {
    values = $bindable(),
    section,
    mode = 'create',
    timezones,
    placesEnabled,
    logoAccept = '',
    logoFile = $bindable(null),
    errors = {},
    named,
  }: {
    values: RestaurantValues;
    section: RestaurantSectionId;
    /** Settings shows the slug fixed and leaves out the owner's fields. */
    mode?: 'create' | 'settings';
    timezones: readonly string[];
    placesEnabled: boolean;
    logoAccept?: string;
    /** The file just picked, for the preview. */
    logoFile?: File | null;
    errors?: RestaurantFieldErrors;
    /** The control's `name` in the remote form it sits in, which Kit insists on. */
    named: (field: RestaurantField) => string;
  } = $props();

  let settings = $derived(mode === 'settings');
  let online = $derived(redeemsOnline(values.redemption as Redemption));
  let hasPhone = $derived(Boolean(values.orderingPhone.trim()));

  let matched = $state<PlaceDetails | null>(null);
  // Stops the slug following the name once it has been typed by hand.
  let slugTouched = false;

  function onNameInput() {
    if (!settings && !slugTouched) values.slug = slugify(values.name);
  }

  // Only what the operator then sees and can change: nothing from Google is stored unseen.
  function applyPlace(details: PlaceDetails) {
    matched = details;
    values.googlePlaceId = details.placeId;
    values.googleReviewUrl = details.reviewUrl;
    if (details.address) values.address = details.address;
    if (details.timeZone) values.timezone = details.timeZone;
    // A re-sync keeps the name guests know, and an ordering site left empty for phone orders.
    if (settings) return;
    values.name = details.name;
    if (!slugTouched) values.slug = slugify(details.name);
    // A starting point, never an overwrite: the listing's website is usually the homepage.
    if (!values.orderingUrl && details.websiteUri) values.orderingUrl = details.websiteUri;
  }
</script>

{#snippet problem(field: RestaurantField)}
  {#if errors[field]}<Field.FieldError>{errors[field]}</Field.FieldError>{/if}
{/snippet}

{#snippet optional()}
  <span class="font-normal text-muted-foreground">(optional)</span>
{/snippet}

{#snippet placeSearch(title: string, hint: string)}
  <Field.Field>
    <Field.FieldLabel for="place-search">{title}</Field.FieldLabel>
    <PlaceSearch label="Search Google for the restaurant…" onselect={applyPlace} />
    <Field.FieldDescription>{hint}</Field.FieldDescription>
  </Field.Field>
{/snippet}

{#if section === 'identity'}
  {#if placesEnabled && !settings}
    {@render placeSearch(
      'Find on Google',
      'Fills in the name, address, review link and time zone, all still editable.',
    )}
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
      id="name"
      name={named('name')}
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
          id="slug"
          name={named('slug')}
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
    <Field.FieldLabel for="timezone">Time zone</Field.FieldLabel>
    <TimezonePicker
      id="timezone"
      name={named('timezone')}
      bind:value={values.timezone}
      zones={timezones}
      invalid={Boolean(errors.timezone)}
    />
    {@render problem('timezone')}
    <Field.FieldDescription>
      How every date and send time reads to this restaurant. Its owner sees it as a city, such as
      New York time.
    </Field.FieldDescription>
  </Field.Field>

  <Field.Field>
    <Field.FieldLabel for="address">Postal address {@render optional()}</Field.FieldLabel>
    <Input id="address" name={named('address')} bind:value={values.address} class="sm:max-w-md" />
    <Field.FieldDescription>
      Printed in every guest email’s footer, as the law requires. Leave it empty to use the
      operator’s address.
    </Field.FieldDescription>
  </Field.Field>

  {#if placesEnabled && settings}
    {@render placeSearch(
      'Re-sync from Google',
      'Refreshes the address, review link and time zone; nothing changes until you save.',
    )}
  {/if}

  <input type="hidden" name={named('googlePlaceId')} value={values.googlePlaceId} />
{:else if section === 'ordering'}
  <Field.Field>
    <Field.FieldLabel for="redemption">How guests use an offer</Field.FieldLabel>
    <NativeSelect.Root
      id="redemption"
      name={named('redemption')}
      class="sm:max-w-md"
      bind:value={values.redemption}
    >
      {#each REDEMPTION_MODES as redemptionMode (redemptionMode)}
        <NativeSelect.Option value={redemptionMode}>
          {REDEMPTION_LABELS[redemptionMode]}
        </NativeSelect.Option>
      {/each}
    </NativeSelect.Root>
    {@render problem('redemption')}
    <Field.FieldDescription>
      {#if values.redemption === 'online'}
        The link opens the ordering site, with nothing for staff to do; with a phone for orders it
        opens a page with both doors.
      {:else if values.redemption === 'in-store'}
        The link opens a page where the guest taps
        <strong class="font-medium">Redeem in store</strong>
        in front of staff; no ordering site needed.
      {:else}
        The link opens a page with a door per way to use it: order online, call, or redeem in store
        in front of staff.
      {/if}
      {#if settings}A change reaches every link already sent.{/if}
    </Field.FieldDescription>
  </Field.Field>

  <Field.Field>
    <Field.FieldLabel for="orderingUrl">
      Ordering site
      {#if !online || hasPhone}{@render optional()}{/if}
    </Field.FieldLabel>
    <Input
      id="orderingUrl"
      name={named('orderingUrl')}
      type="url"
      inputmode="url"
      bind:value={values.orderingUrl}
      required={online && !hasPhone}
      aria-invalid={errors.orderingUrl ? true : undefined}
    />
    {@render problem('orderingUrl')}
    <Field.FieldDescription>
      {#if !online}
        Nothing links here until the mode above has an online door.
      {:else}
        Where the online door sends guests: the general ordering page, not one item’s page.
        {#if hasPhone}Leave it empty for a restaurant that takes orders by phone alone.{/if}
      {/if}
    </Field.FieldDescription>
  </Field.Field>

  <Field.Field>
    <Field.FieldLabel for="orderingPhone">Phone for orders {@render optional()}</Field.FieldLabel>
    <Input
      id="orderingPhone"
      name={named('orderingPhone')}
      type="tel"
      inputmode="tel"
      autocomplete="off"
      bind:value={values.orderingPhone}
      aria-invalid={errors.orderingPhone ? true : undefined}
      class="sm:max-w-xs"
    />
    {@render problem('orderingPhone')}
    <Field.FieldDescription>
      {#if !online}
        Nothing dials it until the mode above has an online door.
      {:else}
        Adds a Call to order door beside Order online. With no ordering site, it is the only door.
      {/if}
    </Field.FieldDescription>
  </Field.Field>

  {#if values.offerDescription !== undefined && values.welcomePromoCode !== undefined}
    <Field.Field>
      <Field.FieldLabel for="offerDescription">Welcome offer</Field.FieldLabel>
      <Textarea
        id="offerDescription"
        name={named('offerDescription')}
        bind:value={values.offerDescription}
        rows={2}
        required
        aria-invalid={errors.offerDescription ? true : undefined}
        class="py-3"
      />
      {@render problem('offerDescription')}
      <Field.FieldDescription>
        Shown to guests exactly as written, such as “A free tiramisù on your next visit”, and reused
        by the birthday offer.
      </Field.FieldDescription>
    </Field.Field>

    <Field.Field>
      <Field.FieldLabel for="welcomePromoCode">
        Welcome promo code {@render optional()}
      </Field.FieldLabel>
      <Input
        id="welcomePromoCode"
        name={named('welcomePromoCode')}
        maxlength={16}
        class="w-48 uppercase"
        autocapitalize="characters"
        spellcheck={false}
        aria-invalid={errors.welcomePromoCode ? true : undefined}
        bind:value={values.welcomePromoCode}
      />
      {@render problem('welcomePromoCode')}
      <Field.FieldDescription>
        Printed beside the offer for the guest to give or staff to key in, such as PIZZA2. Leave it
        empty to send the link alone.
      </Field.FieldDescription>
    </Field.Field>
  {/if}
{:else if section === 'brand'}
  <Field.Field>
    <Field.FieldLabel id="logo-label" for="logo">Logo {@render optional()}</Field.FieldLabel>
    <!-- The real file input sits inside the label: Field puts w-full on every direct child. -->
    <label
      for="logo"
      class="flex cursor-pointer items-center gap-4 rounded-xl border-2 border-dashed border-input bg-background p-4 focus-ring-within transition-colors hover:bg-muted/60"
    >
      {#if logoFile}
        <img
          {@attach fileSrc(logoFile)}
          alt=""
          class="size-12 shrink-0 rounded-xl bg-card object-contain p-1 ring-1 ring-border"
        />
      {:else}
        <RestaurantMark name={values.name} logoKey={null} size="md" class="ring-offset-0" />
      {/if}
      <span class="flex min-w-0 flex-col gap-1">
        <span id="logo-chosen" class="flex items-center gap-2 text-sm font-bold">
          <ImageUpIcon class="size-4 shrink-0" aria-hidden="true" />
          <span class="truncate">{logoFile ? logoFile.name : 'Choose a logo'}</span>
        </span>
        <span class="text-caption leading-snug text-pretty text-muted-foreground">
          {logoFile
            ? 'Uploaded when you create the restaurant. Click to choose another.'
            : 'Without one, guests see the initial instead, on the signup page and in every email.'}
        </span>
      </span>
      <input
        id="logo"
        name={named('logo')}
        type="file"
        accept={logoAccept}
        class="sr-only"
        aria-labelledby="logo-label"
        aria-describedby="logo-chosen logo-hint{errors.logo ? ' logo-error' : ''}"
        aria-invalid={errors.logo ? true : undefined}
        onchange={(event) => (logoFile = event.currentTarget.files?.[0] ?? null)}
      />
    </label>
    {#if errors.logo}<Field.FieldError id="logo-error">{errors.logo}</Field.FieldError>{/if}
    <Field.FieldDescription id="logo-hint">
      PNG, JPEG or WebP, up to 2&nbsp;MB.
    </Field.FieldDescription>
  </Field.Field>

  {#if values.contactEmail !== undefined}
    <Field.Field>
      <Field.FieldLabel for="contactEmail">Reply-to address {@render optional()}</Field.FieldLabel>
      <Input
        id="contactEmail"
        name={named('contactEmail')}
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
{:else if section === 'reviews'}
  <Field.Field>
    <Field.FieldLabel for="googleReviewUrl">
      Google review link {@render optional()}
    </Field.FieldLabel>
    <Input
      id="googleReviewUrl"
      name={named('googleReviewUrl')}
      type="url"
      inputmode="url"
      bind:value={values.googleReviewUrl}
      aria-invalid={errors.googleReviewUrl ? true : undefined}
    />
    {@render problem('googleReviewUrl')}
    <Field.FieldDescription>
      Where the review request sends guests. Without it, none is sent.
    </Field.FieldDescription>
  </Field.Field>
{/if}
