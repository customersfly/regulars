<script lang="ts">
  import { untrack } from 'svelte';
  import { Input } from '$lib/components/ui/input';
  import { Textarea } from '$lib/components/ui/textarea';
  import * as Field from '$lib/components/ui/field';
  import PlaceSearch, { type PlaceDetails } from './place-search.svelte';

  interface Values {
    name: string;
    slug: string;
    codePrefix: string;
    offerDescription: string;
    offerExpiryDays: string;
    avgCheck: string;
    timezone: string;
    contactEmail: string;
    googleReviewUrl: string;
    googlePlaceId: string;
    address: string;
  }

  let {
    values = $bindable(),
    timezones,
    placesEnabled,
    editingSlug = false,
    lockCodePrefix = false,
    currentLogoKey = null,
    logoAccept
  }: {
    values: Values;
    timezones: string[];
    placesEnabled: boolean;
    /** True on the edit form, where the slug is shown but never submitted. */
    editingSlug?: boolean;
    /** True once offers exist — their codes already carry the prefix. */
    lockCodePrefix?: boolean;
    currentLogoKey?: string | null;
    logoAccept: string;
  } = $props();

  let matched = $state<PlaceDetails | null>(null);
  // Suppresses slug auto-suggestion once the admin types their own. On the
  // edit form the slug is fixed, so it starts as already "touched".
  let slugTouched = $state(untrack(() => editingSlug));

  // Only auto-suggest until the admin edits the slug themselves, so their own
  // choice is never overwritten by a later name change.
  function onNameInput() {
    if (editingSlug || slugTouched) return;
    values.slug = slugifyClient(values.name);
  }

  // The only slug-suggestion implementation — the server never invents slugs,
  // it only validates the submitted one (slugProblem in $lib/server/validation),
  // so this just has to produce a good starting point.
  function slugifyClient(name: string): string {
    return name
      .normalize('NFKD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
      .replace(/-+$/, '');
  }

  function applyPlace(details: PlaceDetails) {
    values.name = details.name;
    values.googlePlaceId = details.placeId;
    values.googleReviewUrl = details.reviewUrl;
    if (details.address) values.address = details.address;
    if (details.timeZone) values.timezone = details.timeZone;
    if (!editingSlug && !slugTouched) values.slug = slugifyClient(details.name);
    if (!values.codePrefix) {
      values.codePrefix = (details.name.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3) || 'VIP');
    }
    matched = details;
  }

  const reviewCount = new Intl.NumberFormat('en-US');
</script>

{#if placesEnabled}
  <Field.Field>
    <Field.FieldLabel for="place-search">Find on Google</Field.FieldLabel>
    <PlaceSearch onselect={applyPlace} />
    <Field.FieldDescription>
      Fills in the name, address, review link and timezone. Everything stays editable below.
    </Field.FieldDescription>
  </Field.Field>
{/if}

{#if matched}
  <!-- Address and review standing both come back with the lookup; showing them
       is how the admin confirms they picked the right branch rather than a
       same-named restaurant across town. -->
  <div class="rounded-md bg-muted px-3 py-2 text-sm">
    <p>Matched <span class="font-medium">{matched.name}</span> — {matched.address}</p>
    {#if matched.rating !== null && matched.userRatingCount !== null}
      <p class="text-muted-foreground">
        {matched.rating} stars from {reviewCount.format(matched.userRatingCount)} Google reviews today
      </p>
    {/if}
  </div>
{/if}

<Field.Field>
  <Field.FieldLabel for="name">Restaurant name</Field.FieldLabel>
  <Input id="name" name="name" bind:value={values.name} oninput={onNameInput} required />
</Field.Field>

<Field.Field>
  <Field.FieldLabel for="slug">Signup URL</Field.FieldLabel>
  {#if editingSlug}
    <p class="font-mono text-sm">/{values.slug}/vip</p>
    <Field.FieldDescription>
      Fixed after creation — the printed QR codes point here.
    </Field.FieldDescription>
  {:else}
    <div class="flex items-center gap-1">
      <span class="text-sm text-muted-foreground">/</span>
      <Input
        id="slug"
        name="slug"
        bind:value={values.slug}
        oninput={() => (slugTouched = true)}
        required
      />
      <span class="text-sm text-muted-foreground">/vip</span>
    </div>
    <Field.FieldDescription>
      Lowercase letters, numbers and hyphens. This goes on the printed QR codes and can't be
      changed later.
    </Field.FieldDescription>
  {/if}
</Field.Field>

<Field.Field>
  <Field.FieldLabel for="codePrefix">Offer code prefix</Field.FieldLabel>
  <Input
    id="codePrefix"
    name="codePrefix"
    bind:value={values.codePrefix}
    disabled={lockCodePrefix}
    required={!lockCodePrefix}
  />
  <Field.FieldDescription>
    2–5 letters, shown on every offer code (e.g. {values.codePrefix || 'FIO'}-7X42P9).
  </Field.FieldDescription>
</Field.Field>

<Field.Field>
  <Field.FieldLabel for="offerDescription">Welcome offer</Field.FieldLabel>
  <Textarea
    id="offerDescription"
    name="offerDescription"
    bind:value={values.offerDescription}
    rows={2}
    required
  />
  <Field.FieldDescription>
    Shown to guests exactly as written, e.g. "A free tiramisù on your next visit".
  </Field.FieldDescription>
</Field.Field>

<div class="grid gap-4 sm:grid-cols-2">
  <Field.Field>
    <Field.FieldLabel for="offerExpiryDays">Offer valid for</Field.FieldLabel>
    <div class="flex items-center gap-2">
      <Input
        id="offerExpiryDays"
        name="offerExpiryDays"
        type="number"
        min="1"
        max="365"
        bind:value={values.offerExpiryDays}
        required
      />
      <span class="text-sm text-muted-foreground">days</span>
    </div>
  </Field.Field>

  <Field.Field>
    <Field.FieldLabel for="avgCheck">Average check</Field.FieldLabel>
    <div class="relative">
      <span class="absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">
        $
      </span>
      <Input
        id="avgCheck"
        name="avgCheck"
        type="number"
        step="0.01"
        min="0"
        bind:value={values.avgCheck}
        class="pl-7"
      />
    </div>
    <Field.FieldDescription>Used to estimate revenue from redemptions.</Field.FieldDescription>
  </Field.Field>
</div>

<Field.Field>
  <Field.FieldLabel for="timezone">Timezone</Field.FieldLabel>
  <Input id="timezone" name="timezone" list="timezones" bind:value={values.timezone} required />
  <datalist id="timezones">
    {#each timezones as tz (tz)}
      <option value={tz}></option>
    {/each}
  </datalist>
  <Field.FieldDescription>
    Decides when offers expire and how every date reads to this restaurant.
  </Field.FieldDescription>
</Field.Field>

<Field.Field>
  <Field.FieldLabel for="googleReviewUrl">Google review link</Field.FieldLabel>
  <Input
    id="googleReviewUrl"
    name="googleReviewUrl"
    type="url"
    bind:value={values.googleReviewUrl}
  />
  <Field.FieldDescription>Where the review request sends guests.</Field.FieldDescription>
</Field.Field>

<Field.Field>
  <Field.FieldLabel for="contactEmail">Contact email</Field.FieldLabel>
  <Input id="contactEmail" name="contactEmail" type="email" bind:value={values.contactEmail} />
  <Field.FieldDescription>
    Where guest replies go. Our sending address doesn't receive mail, so without this a guest who
    replies reaches nobody.
  </Field.FieldDescription>
</Field.Field>

<Field.Field>
  <Field.FieldLabel for="address">Postal address</Field.FieldLabel>
  <Input id="address" name="address" bind:value={values.address} />
  <Field.FieldDescription>
    Printed in the footer of every email to this restaurant's guests, which the law requires. Left
    blank, the footer falls back to CustomersFly's own address.
  </Field.FieldDescription>
</Field.Field>

<Field.Field>
  <Field.FieldLabel for="logo">Logo</Field.FieldLabel>
  {#if currentLogoKey}
    <img
      src="/logos/{currentLogoKey}"
      alt="Current logo"
      class="size-12 rounded-full object-cover"
    />
  {/if}
  <Input id="logo" name="logo" type="file" accept={logoAccept} />
  <Field.FieldDescription>
    PNG, JPEG or WebP, up to 2 MB. Shown on the signup page and at the top of every email to
    guests; the owner can change it from their dashboard's Settings.{currentLogoKey
      ? ' Choosing a new file replaces the current one.'
      : ''}
  </Field.FieldDescription>
</Field.Field>

<input type="hidden" name="googlePlaceId" value={values.googlePlaceId} />
