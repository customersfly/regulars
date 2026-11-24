<script lang="ts">
  import { modeOf, redeemsInStore, redeemsOnline } from '#lib/redemption.js';
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
  import StoreIcon from '@lucide/svelte/icons/store';
  import { guestAccent } from '#lib/guest-accent.js';
  import { signupPath } from '#lib/guest-links.js';
  import { monogramLetter } from '#lib/monogram.js';
  import { hostOf } from '#lib/utils.js';
  import { fileSrc } from '#lib/actions/file-src.js';

  /**
   * The guest's side of the form being filled in, live: the signup page and the
   * welcome message. A printed object, so its paper is literal `oklch()` and is
   * not themed: that is what a guest's phone shows whatever mode it is in. The
   * ink is the house amber, which is what a restaurant created here starts with
   * until its accent is changed.
   */
  let {
    name,
    slug,
    offerDescription,
    welcomePromoCode,
    redemption,
    orderingUrl,
    orderingPhone = '',
    orderingAsked = true,
    logoFile = null
  }: {
    name: string;
    slug: string;
    /** The first welcome offer, the one this form edits. A welcome can offer several; this draws one. */
    offerDescription: string;
    welcomePromoCode: string;
    /** The form's raw select value; each door the mode has draws its own row. */
    redemption: string;
    orderingUrl: string;
    /** The phone for orders as typed; it stands in for the site when that is empty. */
    orderingPhone?: string;
    /** Whether the form has reached the ordering site field; until then an empty one is not a gap. */
    orderingAsked?: boolean;
    /** A logo picked but not yet uploaded. */
    logoFile?: File | null;
  } = $props();

  // The guest paper, as literal values: cream, its ink, and the muted grey on it.
  const PAPER = 'oklch(0.985 0.012 85)';
  const PAPER_INK = 'oklch(0.22 0.02 50)';
  const PAPER_MUTED = 'oklch(0.45 0.02 60)';
  const PAPER_SHADE = 'oklch(0.93 0.015 80)';

  // A new restaurant starts on the house amber; the accent is changed later.
  const accent = guestAccent(null);

  let displayName = $derived(name.trim() || 'Your restaurant');
  let displaySlug = $derived(slug.trim() || 'your-restaurant');
  let offer = $derived(offerDescription.trim());
  let promo = $derived(welcomePromoCode.trim().toUpperCase());
  // A draft form's value, parsed as the saved row will be.
  let inStore = $derived(redeemsInStore(modeOf(redemption)));
  let online = $derived(redeemsOnline(modeOf(redemption)));

  // The host alone. An address that will not parse is shown as typed, not as "nowhere yet".
  let ordering = $derived(orderingUrl.trim() ? hostOf(orderingUrl.trim()) : null);
  // With no site, a phone is where the online door's row leads: the page, with Call to order alone.
  let byPhone = $derived(!ordering && orderingPhone.trim() !== '');
</script>

<div class="flex flex-col gap-3">
  <p class="text-sm font-bold text-muted-foreground">What the guest gets</p>

  <div
    class="flex flex-col items-center gap-2.5 rounded-3xl p-6 text-center"
    style="background-color: {PAPER}; color: {PAPER_INK}"
  >
    {#if logoFile}
      <img
        {@attach fileSrc(logoFile)}
        alt="{displayName} logo"
        class="block h-auto max-h-13 w-auto max-w-40 object-contain"
      />
    {:else}
      <!-- `aria-hidden`: the name it stands for is the line below it. -->
      <span
        class="flex size-13 shrink-0 items-center justify-center rounded-full font-display text-2xl"
        style="background-color: {accent.fill}; color: {accent.onFill}"
        aria-hidden="true"
      >
        {monogramLetter(displayName)}
      </span>
    {/if}

    <p class="font-display text-[22px] text-balance">{displayName}</p>

    <p class="text-sm leading-relaxed" style="color: {PAPER_MUTED}">
      Join the VIP club and get
      {#if offer}
        <strong class="font-bold" style="color: {PAPER_INK}">{offer.toLowerCase()}</strong>
      {:else}
        <span
          class="rounded px-7 py-0.5 align-middle text-transparent"
          style="background-color: {PAPER_SHADE}"
        >
          offer
        </span>
      {/if}, plus the occasional treat, only for VIPs.
    </p>

    <span
      class="mt-1 inline-flex rounded-xl px-5 py-3 text-small font-bold"
      style="background-color: {accent.fill}; color: {accent.onFill}"
    >
      Join the club
    </span>

    <p class="font-mono text-xs break-all" style="color: {PAPER_MUTED}">
      customersfly.com{signupPath(displaySlug)}
    </p>
  </div>

  <div class="flex flex-col gap-2 rounded-3xl bg-card p-4 shadow-hard">
    <p class="text-xs font-bold">Their welcome offer</p>
    <!-- One row per door the link has. -->
    {#if online}
      <div class="flex flex-wrap items-center gap-1.5 text-[0.7rem] text-muted-foreground">
        <span class="rounded-md bg-background px-2 py-1 font-mono">/go/&hellip;</span>
        <ArrowUpRightIcon class="size-3 shrink-0" aria-hidden="true" />
        {#if ordering}
          <span class="rounded-md bg-background px-2 py-1 font-mono break-all text-foreground">
            {ordering}
          </span>
        {:else if byPhone}
          <span class="rounded-md bg-background px-2 py-1 text-foreground">
            Call to order, from the gift page
          </span>
        {:else if orderingAsked}
          <span class="rounded-md bg-destructive/10 px-2 py-1 text-destructive">nowhere yet</span>
        {:else}
          <!-- Neutral before the step that asks for it: not an error for a question not yet put. -->
          <span class="rounded-md bg-background px-2 py-1">Set in step 2</span>
        {/if}
      </div>
    {/if}
    {#if inStore}
      <div class="flex flex-wrap items-center gap-1.5 text-[0.7rem] text-muted-foreground">
        <span class="rounded-md bg-background px-2 py-1 font-mono">/go/&hellip;</span>
        <StoreIcon class="size-3 shrink-0" aria-hidden="true" />
        <span class="rounded-md bg-background px-2 py-1 text-foreground">
          Redeem in store, in front of staff
        </span>
      </div>
    {/if}
    <p class="text-[0.7rem] leading-relaxed text-muted-foreground">
      {#if promo}
        Sent with the code <span class="font-mono font-bold text-foreground">{promo}</span>
        {online && byPhone
          ? inStore
            ? 'to give when ordering by phone or read out at the counter.'
            : 'to give when ordering by phone.'
          : online && inStore
            ? 'to enter at checkout or read out at the counter.'
            : online
              ? 'to enter at checkout.'
              : 'for staff to key into the till.'}
      {:else}
        Sent as the link alone, with no code.
      {/if}
    </p>
  </div>
</div>
