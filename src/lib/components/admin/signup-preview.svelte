<script lang="ts">
  import { modeOf, redeemsInStore, redeemsOnline } from '$lib/redemption';
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
  import StoreIcon from '@lucide/svelte/icons/store';
  import { guestAccent } from '$lib/guest-accent';
  import { monogramLetter } from '$lib/monogram';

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
    logoKey = null,
    logoFile = null
  }: {
    name: string;
    slug: string;
    /** The first welcome offer, the one this form edits. A welcome can offer several; this draws one. */
    offerDescription: string;
    welcomePromoCode: string;
    /** The form's raw select value; anything but the two in-store modes draws the online hop. */
    redemption: string;
    orderingUrl: string;
    logoKey?: string | null;
    /** A logo picked but not yet uploaded — it has no key to be fetched by. */
    logoFile?: File | null;
  } = $props();

  // The guest paper, as literal values: cream, its ink, and the muted grey on it.
  const PAPER = 'oklch(0.985 0.012 85)';
  const PAPER_INK = 'oklch(0.22 0.02 50)';
  const PAPER_MUTED = 'oklch(0.45 0.02 60)';
  const PAPER_SHADE = 'oklch(0.93 0.015 80)';

  // A new restaurant starts on the house amber; the accent is changed later.
  const accent = guestAccent(null);

  // Revoked when replaced or on teardown: an object URL pins the whole file in memory until it is.
  let logoSrc = $state<string | null>(null);
  $effect(() => {
    if (!logoFile) {
      logoSrc = null;
      return;
    }
    const url = URL.createObjectURL(logoFile);
    logoSrc = url;
    return () => URL.revokeObjectURL(url);
  });

  let displayName = $derived(name.trim() || 'Your restaurant');
  let displaySlug = $derived(slug.trim() || 'your-restaurant');
  let offer = $derived(offerDescription.trim());
  let promo = $derived(welcomePromoCode.trim().toUpperCase());
  // A draft form's value, parsed as the saved row will be.
  let inStore = $derived(redeemsInStore(modeOf(redemption)));
  let online = $derived(redeemsOnline(modeOf(redemption)));
  let logo = $derived(logoSrc ?? (logoKey ? `/logos/${logoKey}` : null));

  // The host alone. An address that will not parse is shown as typed, not as "nowhere yet".
  let ordering = $derived.by(() => {
    const raw = orderingUrl.trim();
    if (!raw) return null;
    try {
      return new URL(raw).host;
    } catch {
      return raw;
    }
  });
</script>

<div class="flex flex-col gap-3">
  <p class="text-sm font-bold text-muted-foreground">What the guest gets</p>

  <div
    class="flex flex-col items-center gap-2.5 rounded-3xl p-6 text-center"
    style="background-color: {PAPER}; color: {PAPER_INK}"
  >
    {#if logo}
      <img
        src={logo}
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
          style="background-color: {PAPER_SHADE}">offer</span
        >
      {/if}, plus the occasional treat, only for VIPs.
    </p>

    <span
      class="mt-1 inline-flex rounded-[0.875rem] px-5 py-3 text-[15px] font-bold"
      style="background-color: {accent.fill}; color: {accent.onFill}"
    >
      Join the club
    </span>

    <p class="font-mono text-xs break-all" style="color: {PAPER_MUTED}">
      customersfly.com/{displaySlug}/vip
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
        {:else}
          <span class="rounded-md bg-destructive/10 px-2 py-1 text-destructive">nowhere yet</span>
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
        {online && inStore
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
