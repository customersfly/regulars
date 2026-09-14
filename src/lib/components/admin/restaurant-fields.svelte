<script lang="ts">
  import { untrack } from 'svelte';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import { Input } from '$lib/components/ui/input';
  import { Textarea } from '$lib/components/ui/textarea';
  import * as Field from '$lib/components/ui/field';
  import * as NativeSelect from '$lib/components/ui/native-select';
  import { REDEMPTION_LABELS, REDEMPTION_MODES } from '$lib/redemption';
  import PlaceSearch, { type PlaceDetails } from './place-search.svelte';
  import type { RestaurantSectionId } from './restaurant-form-sections';

  interface Values {
    name: string;
    slug: string;
    offerDescription: string;
    welcomePromoCode: string;
    redemption: string;
    orderingUrl: string;
    timezone: string;
    contactEmail: string;
    googleReviewUrl: string;
    googlePlaceId: string;
    address: string;
  }

  /**
   * The restaurant form's fields, one group at a time.
   *
   * It renders exactly one `section` per instance — the groups and their order
   * live in `restaurant-form-sections.ts` — because its two callers lay the
   * same fields out differently and neither wants the whole form in one lump:
   * the create page walks the groups as steps, the settings page stacks them
   * as cards with a rail. The markup stays here, once, so the two cannot drift
   * apart on what a field is called or what its description warns about.
   *
   * A caller is responsible for rendering **every** section: `googlePlaceId`
   * is a hidden input inside `identity`, and a group left out is a column
   * silently submitted empty.
   */
  let {
    values = $bindable(),
    section,
    timezones,
    placesEnabled,
    editingSlug = false,
    seedsBirthdayOffer = false,
    welcomeOfferCount = 0,
    currentLogoKey = null,
    logoAccept,
    onlogo
  }: {
    values: Values;
    section: RestaurantSectionId;
    timezones: string[];
    placesEnabled: boolean;
    /** True on the edit form, where the slug is shown but never submitted. */
    editingSlug?: boolean;
    /**
     * True on the create form, where this text also opens the birthday
     * campaign. Its own flag rather than `!editingSlug`: the two happen to
     * coincide today, but one is about a locked column and the other about a
     * campaign that does not exist yet, and the note must disappear the moment
     * provisioning stops seeding one — on the edit form it would be a lie
     * either way, since a birthday campaign that already exists is never
     * rewritten by this form.
     */
    seedsBirthdayOffer?: boolean;
    /**
     * How many offers this restaurant's welcome already sends.
     *
     * Zero on the create form, where there is no restaurant yet. Above one it
     * is named in the field's description, because a welcome carrying three
     * offers and a box editing the first is exactly the state an admin would
     * otherwise misread (decisions.md §52).
     */
    welcomeOfferCount?: number;
    currentLogoKey?: string | null;
    logoAccept: string;
    /**
     * The file the admin just picked, or null when they cleared it. Both pages
     * preview the mark a guest would get, and a file chosen here has no key to
     * preview it by — so the picker reports it rather than each page reaching
     * into a DOM node it does not own.
     */
    onlogo?: (file: File | null) => void;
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
    // A starting point, never an overwrite: the listing's website is usually
    // the restaurant's homepage, and the admin refines it to the ordering page.
    if (!values.orderingUrl && details.websiteUri) values.orderingUrl = details.websiteUri;
    matched = details;
  }

  const reviewCount = new Intl.NumberFormat('en-US');
</script>

{#if section === 'identity'}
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
    <Field.FieldLabel for="timezone">Timezone</Field.FieldLabel>
    <Input id="timezone" name="timezone" list="timezones" bind:value={values.timezone} required />
    <datalist id="timezones">
      {#each timezones as tz (tz)}
        <option value={tz}></option>
      {/each}
    </datalist>
    <Field.FieldDescription>
      How every date and send time reads to this restaurant.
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

  <input type="hidden" name="googlePlaceId" value={values.googlePlaceId} />
{:else if section === 'offer'}
  <Field.Field>
    <Field.FieldLabel for="redemption">How guests use it</Field.FieldLabel>
    <NativeSelect.Root
      id="redemption"
      name="redemption"
      class="w-full sm:w-72"
      bind:value={values.redemption}
    >
      {#each REDEMPTION_MODES as mode (mode)}
        <NativeSelect.Option value={mode}>{REDEMPTION_LABELS[mode]}</NativeSelect.Option>
      {/each}
    </NativeSelect.Root>
    <Field.FieldDescription>
      {#if values.redemption === 'online'}
        The link in every message opens the ordering site directly. Nothing for staff to do.
      {:else if values.redemption === 'in-store'}
        The link opens a page where the guest taps <strong class="font-medium"
          >Redeem in store</strong
        > in front of staff, then shows a ten-minute countdown. No ordering site needed.
      {:else}
        The link opens a page with both doors: order online, or redeem in store in front of staff.
      {/if}
      Owners see this on their Settings page but cannot change it — it changes what every link already
      in guests' inboxes does.
    </Field.FieldDescription>
  </Field.Field>

  <Field.Field>
    <Field.FieldLabel for="orderingUrl">Ordering site</Field.FieldLabel>
    <Input
      id="orderingUrl"
      name="orderingUrl"
      type="url"
      bind:value={values.orderingUrl}
      required={values.redemption !== 'in-store'}
    />
    <Field.FieldDescription>
      {#if values.redemption === 'in-store'}
        Optional for an in-store restaurant — nothing links to it until the mode above changes.
      {:else}
        Where guests order online — the online door of every offer link sends them here.
      {/if}
    </Field.FieldDescription>
  </Field.Field>

  <Field.Field>
    <Field.FieldLabel for="offerDescription">First welcome offer</Field.FieldLabel>
    <Textarea
      id="offerDescription"
      name="offerDescription"
      bind:value={values.offerDescription}
      rows={2}
      required
    />
    <Field.FieldDescription>
      Shown to guests exactly as written, e.g. "A free tiramisù on your next visit".
      {#if seedsBirthdayOffer}
        It also opens the <strong class="font-medium">birthday offer</strong>, which starts sending
        on guests' birthdays right away — the owner rewords that one separately on their Campaigns
        page, so write something worth honouring on any day, not only at signup.
      {/if}
      <!-- A welcome can give a guest a choice of several offers, and this field
           is the first of them. Saying so here is what stops an admin coming
           back to this box looking for the other two. -->
      A welcome can give guests a choice of offers{welcomeOfferCount > 1
        ? ` — this restaurant offers ${welcomeOfferCount}`
        : ''}; the owner adds, orders and retires the rest on their Campaigns page, and this field
      always edits the first.
    </Field.FieldDescription>
  </Field.Field>

  <Field.Field>
    <Field.FieldLabel for="welcomePromoCode">Welcome promo code</Field.FieldLabel>
    <Input
      id="welcomePromoCode"
      name="welcomePromoCode"
      maxlength={16}
      placeholder="BOGOPIZZA"
      class="w-48 uppercase"
      bind:value={values.welcomePromoCode}
    />
    <Field.FieldDescription>
      Optional — the code guests enter at the ordering checkout, or that staff key into the till.
      Printed beside the first offer in the welcome message and on its ticket; leave it empty to
      send the link alone.
    </Field.FieldDescription>
  </Field.Field>
{:else if section === 'brand'}
  <Field.Field>
    <Field.FieldLabel for="logo">Logo</Field.FieldLabel>
    <!-- The preview is `brand-mark`, not a bare `<img>`, for two reasons.
         A restaurant with no logo has a mark all the same — the monogram its
         guests and its emails already show — and this is the panel where an
         admin decides whether to replace it, so it has to be the thing being
         replaced rather than an empty space where one would be.

         And it is wrapped, deliberately: `Field` in its vertical orientation
         puts `w-full` on every direct child, so the bare `<img class="size-12">`
         that used to sit here was stretched to the column's width at 48px tall —
         a squashed logo, on the page whose job is to show what the logo looks
         like. The wrapper takes the stretch; the mark keeps its size. -->
    <div class="flex items-center gap-3 rounded-lg border bg-muted/40 p-3">
      <BrandMark
        name={values.name}
        logoKey={currentLogoKey}
        class="size-12 shrink-0 text-lg ring-offset-0"
      />
      <div class="min-w-0 flex-1">
        <p class="text-sm font-medium">{currentLogoKey ? 'Current logo' : 'No logo yet'}</p>
        <p class="text-xs text-muted-foreground">
          {currentLogoKey
            ? 'What guests see on the signup page and at the top of every email.'
            : 'Guests see this initial instead, on the signup page and in every email.'}
        </p>
      </div>
    </div>
    <Input
      id="logo"
      name="logo"
      type="file"
      accept={logoAccept}
      onchange={(event) => onlogo?.(event.currentTarget.files?.[0] ?? null)}
    />
    <Field.FieldDescription>
      PNG, JPEG or WebP, up to 2 MB. The owner can change it from their dashboard's Settings.{currentLogoKey
        ? ' Choosing a new file replaces the current one.'
        : ''}
    </Field.FieldDescription>
  </Field.Field>
{:else if section === 'contact'}
  <Field.Field>
    <Field.FieldLabel for="contactEmail">Contact email</Field.FieldLabel>
    <Input id="contactEmail" name="contactEmail" type="email" bind:value={values.contactEmail} />
    <Field.FieldDescription>
      Where guest replies go. Our sending address doesn't receive mail, so without this a guest who
      replies reaches nobody.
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
{/if}
