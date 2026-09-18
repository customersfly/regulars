<script lang="ts">
  import { untrack } from 'svelte';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import { FIELD } from '$lib/components/admin/styles';
  import { Input } from '$lib/components/ui/input';
  import { Textarea } from '$lib/components/ui/textarea';
  import * as Field from '$lib/components/ui/field';
  import * as NativeSelect from '$lib/components/ui/native-select';
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
  import { REDEMPTION_LABELS, REDEMPTION_MODES } from '$lib/redemption';
  import PlaceSearch, { type PlaceDetails } from './place-search.svelte';
  import type { RestaurantSectionId } from './restaurant-form-sections';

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

  // The restaurant form's fields, one `section` per instance (groups and order
  // in `restaurant-form-sections.ts`), shared by the create and settings pages.
  // A caller must render every section its mode lists: `googlePlaceId` is a
  // hidden input inside `identity`, and a group left out is a column submitted empty.
  let {
    values = $bindable(),
    section,
    mode = 'create',
    timezones,
    placesEnabled,
    seedsBirthdayOffer = false,
    currentLogoKey = null,
    logoAccept = '',
    onlogo
  }: {
    values: Values;
    section: RestaurantSectionId;
    /** Settings shows the slug fixed and renders only the admin-owned fields. */
    mode?: 'create' | 'settings';
    timezones: string[];
    placesEnabled: boolean;
    /** True where this text also opens the birthday campaign; its own flag so the note tracks provisioning. */
    seedsBirthdayOffer?: boolean;
    currentLogoKey?: string | null;
    logoAccept?: string;
    /** The file the admin just picked, or null when cleared, for the create page's preview. */
    onlogo?: (file: File | null) => void;
  } = $props();

  let settings = $derived(mode === 'settings');

  let matched = $state<PlaceDetails | null>(null);
  // Suppresses slug auto-suggestion once the admin types their own.
  let slugTouched = $state(untrack(() => mode === 'settings'));

  function onNameInput() {
    if (settings || slugTouched) return;
    values.slug = slugifyClient(values.name);
  }

  // The only slug-suggestion implementation; the server only validates (`slugProblem`).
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
    if (!settings && !slugTouched) values.slug = slugifyClient(details.name);
    // A starting point, never an overwrite: the listing's website is usually the homepage.
    if (!settings && !values.orderingUrl && details.websiteUri) {
      values.orderingUrl = details.websiteUri;
    }
    matched = details;
  }

  const reviewCount = new Intl.NumberFormat('en-US');

  /** The owner's pages for this restaurant, which is where settings sends the rest. */
  let ownerBase = $derived(`/dashboard/${values.slug}`);
</script>

{#if section === 'identity'}
  <!-- The lookup leads the create form and follows the fields on settings, as a re-sync. -->
  {#if placesEnabled && !settings}
    <Field.Field>
      <Field.FieldLabel for="place-search">Find on Google</Field.FieldLabel>
      <PlaceSearch onselect={applyPlace} />
      <Field.FieldDescription>
        Fills in the name, address, review link and timezone. Everything stays editable below.
      </Field.FieldDescription>
    </Field.Field>
  {/if}

  {#if matched}
    <div class="rounded-xl bg-background px-3.5 py-2.5 text-sm">
      <p>Matched <span class="font-bold">{matched.name}</span>, {matched.address}</p>
      {#if matched.rating !== null && matched.userRatingCount !== null}
        <p class="text-muted-foreground">
          {matched.rating} stars from {reviewCount.format(matched.userRatingCount)} Google reviews today
        </p>
      {/if}
    </div>
  {/if}

  <Field.Field>
    <Field.FieldLabel for="name">Restaurant name</Field.FieldLabel>
    <Input
      id="name"
      name="name"
      bind:value={values.name}
      oninput={onNameInput}
      required
      class={FIELD}
    />
  </Field.Field>

  <Field.Field>
    <Field.FieldLabel for="slug">Signup URL</Field.FieldLabel>
    {#if settings}
      <p class="font-mono text-sm">/{values.slug}/vip</p>
      <Field.FieldDescription>
        Fixed after creation. The printed QR codes point here.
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
          class="{FIELD} flex-1"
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
    <Input
      id="timezone"
      name="timezone"
      list="timezones"
      bind:value={values.timezone}
      required
      class={FIELD}
    />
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
    <Input id="address" name="address" bind:value={values.address} class={FIELD} />
    <Field.FieldDescription>
      Printed in the footer of every email to this restaurant's guests, which the law requires. Left
      blank, the footer falls back to CustomersFly's own address.
    </Field.FieldDescription>
  </Field.Field>

  {#if placesEnabled && settings}
    <Field.Field>
      <Field.FieldLabel for="place-search">Re-sync from Google</Field.FieldLabel>
      <PlaceSearch onselect={applyPlace} />
      <Field.FieldDescription>
        Refreshes the address, review link and timezone above from the listing. Nothing changes
        until you save.
      </Field.FieldDescription>
    </Field.Field>
  {/if}

  <input type="hidden" name="googlePlaceId" value={values.googlePlaceId} />
{:else if section === 'offer'}
  <Field.Field>
    <Field.FieldLabel for="redemption">How guests use it</Field.FieldLabel>
    <NativeSelect.Root
      id="redemption"
      name="redemption"
      class="{FIELD} w-full sm:w-72"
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
        The link in every message opens the ordering site directly. Nothing for staff to do.
      {:else if values.redemption === 'in-store'}
        The link opens a page where the guest taps <strong class="font-medium"
          >Redeem in store</strong
        > in front of staff, then shows a ten-minute countdown. No ordering site needed.
      {:else}
        The link opens a page with both doors: order online, or redeem in store in front of staff.
      {/if}
      Owners see this on their Settings page but cannot change it. It changes what every link already
      in guests' inboxes does.
      {#if settings}
        A mode with an online door needs an ordering site, which the owner sets.
      {/if}
    </Field.FieldDescription>
  </Field.Field>

  {#if settings}
    <div class="rounded-xl bg-background p-4 text-sm">
      <p class="font-bold">Welcome offers, ordering site, reply-to address and logo</p>
      <p class="mt-1 text-[13px] leading-relaxed text-muted-foreground">
        Set here when the restaurant was created, and the owner's from then on. Edit them where the
        owner does.
      </p>
      <div class="mt-2.5 flex flex-wrap gap-2">
        <a
          href="{ownerBase}/campaigns/automations/welcome"
          target="_blank"
          rel="noopener"
          class="inline-flex items-center gap-1.5 rounded-full bg-card px-3 py-1.5 text-xs font-bold hover:bg-accent"
        >
          Welcome offers
          <ArrowUpRightIcon class="size-3" />
        </a>
        <a
          href="{ownerBase}/settings"
          target="_blank"
          rel="noopener"
          class="inline-flex items-center gap-1.5 rounded-full bg-card px-3 py-1.5 text-xs font-bold hover:bg-accent"
        >
          Ordering site, reply-to and logo
          <ArrowUpRightIcon class="size-3" />
        </a>
      </div>
    </div>
  {:else}
    <Field.Field>
      <Field.FieldLabel for="orderingUrl">Ordering site</Field.FieldLabel>
      <Input
        id="orderingUrl"
        name="orderingUrl"
        type="url"
        bind:value={values.orderingUrl}
        required={values.redemption !== 'in-store'}
        class={FIELD}
      />
      <Field.FieldDescription>
        {#if values.redemption === 'in-store'}
          Optional for an in-store restaurant. Nothing links to it until the mode above changes.
        {:else}
          Where guests order online. The online door of every offer link sends them here, unless an
          offer carries a link of its own. Put the generic ordering page here, not one item's page.
        {/if}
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
        class="{FIELD} py-3"
      />
      <Field.FieldDescription>
        Shown to guests exactly as written, e.g. "A free tiramisù on your next visit".
        {#if seedsBirthdayOffer}
          It also opens the <strong class="font-medium">birthday offer</strong>, which starts
          sending on guests' birthdays right away. The owner rewords that one separately on their
          Campaigns page, so write something worth honouring on any day, not only at signup.
        {/if}
        Once the restaurant exists, the owner can reword it and add up to four more for guests to choose
        from, on their Campaigns page.
      </Field.FieldDescription>
    </Field.Field>

    <Field.Field>
      <Field.FieldLabel for="welcomePromoCode">Welcome promo code</Field.FieldLabel>
      <Input
        id="welcomePromoCode"
        name="welcomePromoCode"
        maxlength={16}
        placeholder="BOGOPIZZA"
        class="{FIELD} w-48 uppercase"
        bind:value={values.welcomePromoCode}
      />
      <Field.FieldDescription>
        Optional: {values.redemption === 'in-store'
          ? 'the code staff key into the till'
          : values.redemption === 'both'
            ? 'the code guests enter at the ordering checkout, or that staff key into the till'
            : 'the code guests enter at the ordering checkout'}. Printed beside the offer in the
        welcome message and on its ticket; leave it empty to send the link alone.
      </Field.FieldDescription>
    </Field.Field>
  {/if}
{:else if section === 'brand' && !settings}
  <Field.Field>
    <Field.FieldLabel for="logo">Logo</Field.FieldLabel>
    <!-- Wrapped on purpose: `Field` puts `w-full` on every direct child and would stretch the mark. -->
    <div class="flex items-center gap-3 rounded-xl bg-background p-4">
      <BrandMark name={values.name} logoKey={currentLogoKey} size="md" class="ring-offset-0" />
      <div class="min-w-0 flex-1">
        <p class="text-sm font-bold">{currentLogoKey ? 'Current logo' : 'No logo yet'}</p>
        <p class="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">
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
      class="{FIELD} py-3"
      onchange={(event) => onlogo?.(event.currentTarget.files?.[0] ?? null)}
    />
    <Field.FieldDescription>
      PNG, JPEG or WebP, up to 2 MB. The owner can change it from their dashboard's Settings.
    </Field.FieldDescription>
  </Field.Field>
{:else if section === 'contact'}
  {#if !settings}
    <Field.Field>
      <Field.FieldLabel for="contactEmail">Reply-to address</Field.FieldLabel>
      <Input
        id="contactEmail"
        name="contactEmail"
        type="email"
        bind:value={values.contactEmail}
        class={FIELD}
      />
      <Field.FieldDescription>
        Where a guest who replies to any of this restaurant's emails lands. Our sending address
        doesn't receive mail, so without this a reply reaches nobody. The owner can change it from
        their dashboard's Settings.
      </Field.FieldDescription>
    </Field.Field>
  {/if}

  <Field.Field>
    <Field.FieldLabel for="googleReviewUrl">Google review link</Field.FieldLabel>
    <Input
      id="googleReviewUrl"
      name="googleReviewUrl"
      type="url"
      bind:value={values.googleReviewUrl}
      class={FIELD}
    />
    <Field.FieldDescription>Where the review request sends guests.</Field.FieldDescription>
  </Field.Field>
{/if}
