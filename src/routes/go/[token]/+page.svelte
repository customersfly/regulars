<script lang="ts">
  import { listOr } from '#lib/format.js';
  import { reviewPath } from '#lib/guest-links.js';
  import { page } from '$app/state';
  import { REDEEM_WINDOW_MS, isLive, type LiveAnchor } from '#lib/redeem-window.js';
  import Seo from '#lib/components/seo.svelte';
  import DemoStepper from '#lib/components/demo/demo-stepper.svelte';
  import GuestPage from '#lib/components/guest/guest-page.svelte';
  import GuestMasthead from '#lib/components/guest/guest-masthead.svelte';
  import GiftTicket from '#lib/components/guest/gift-ticket.svelte';
  import ReferFriend from '#lib/components/guest/refer-friend.svelte';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import type { ActionData, PageData } from './$types';

  /**
   * The hosted offer page: a ticket per gift while the guest is choosing, the
   * pick alone afterwards. Choosing is page state and writes nothing; the pick
   * is still the first door tapped.
   */
  let { data, form }: { data: PageData; form: ActionData } = $props();

  let gifts = $derived(data.items);
  let choosing = $derived(gifts.length > 1);

  // The redemption on this device's clock, with its gift id: between a redeem
  // landing and the re-fetch every ticket is still drawn, and only the tapped
  // one may show the staff screen. Seeded from the load, so the countdown
  // survives a reload at the counter; a redeem sets it before the re-fetch.
  let live = $derived<{ id: string; anchor: LiveAnchor } | null>(
    gifts.length === 1 && data.redeemedAgoMs !== null && data.redeemedAgoMs < REDEEM_WINDOW_MS
      ? { id: gifts[0].id, anchor: { clientMs: Date.now(), ageMs: data.redeemedAgoMs } }
      : null
  );

  // Ticks every second while the screen is live; the cleanup stops it when the window closes.
  let now = $state(Date.now());
  let anyLive = $derived(isLive(live?.anchor ?? null, now));
  $effect(() => {
    if (!anyLive) return;
    now = Date.now();
    const id = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(id);
  });

  let redeemed = $derived(data.redeemedAt !== null || live !== null);
  /** Spent and off the staff screen: the time to ask for a referral or a review. */
  let afterward = $derived(redeemed && !anyLive && !choosing);

  // A refusal is raised on its own ticket; a lost pick also above the page,
  // since its ticket stops being drawn once the page learns of the pick.
  let failMessage = $derived(form && 'message' in form ? form.message : null);
  let failedGift = $derived((form && 'item' in form && form.item) || null);
  let pickRefused = $derived(Boolean(form && 'refused' in form && form.refused === 'chosen'));

  // Client-only and never sent: a door on the chosen ticket writes the pick.
  // A refusal selects the gift it names, or its message would sit on a folded
  // row; `choose` overrides it. Read through `gifts`, so an id the re-fetch no
  // longer draws selects nothing.
  let selectedId = $derived<string | null>(choosing ? failedGift : null);
  let selected = $derived(choosing ? (gifts.find((g) => g.id === selectedId) ?? null) : null);

  // A redemption in flight stops the rows offering another gift until the re-fetch.
  let locked = $derived(live !== null);

  // Undoing a selection removes the focused Change button, so focus returns to the heading.
  let choiceHeading = $state<HTMLElement>();
  function unchoose() {
    selectedId = null;
    choiceHeading?.focus();
  }

  /** Which doors the set has, for the one sentence that explains the choice. */
  let doors = $derived(
    listOr(
      [
        gifts.some((g) => g.canOrderOnline) ? 'online' : null,
        data.callPhone ? 'by phone' : null,
        data.canRedeemInStore ? 'in store' : null
      ].filter((door) => door !== null)
    )
  );

  /** A single gift picked from several says so; one that was always alone does not. */
  let picked = $derived(!choosing && data.optionCount > 1);

  let title = $derived(choosing ? 'Pick your gift' : 'Your gift');
  let heading = $derived(
    anyLive ? 'Show this to staff' : redeemed ? 'Your gift, enjoyed' : picked ? 'Your pick' : title
  );

  // The tracked review link resolves the restaurant's URL from this token, so
  // the token stays in the address bar and out of the load's payload.
  let reviewHref = $derived(reviewPath(page.params.token ?? ''));
</script>

<Seo
  title="{title} from {data.restaurantName}"
  description="{title} from {data.restaurantName}."
  noindex
/>

<GuestPage accent={data.accent}>
  {#snippet stepper()}
    {#if data.isDemo}
      <DemoStepper step={3} done={2} tone="paper" />
    {/if}
  {/snippet}

  {#if data.isDemo}
    <p class="mb-6 text-center text-sm text-muted-foreground">
      This is the page your guest’s link opens, from the text, the email, or the signup screen.
    </p>
  {/if}

  <GuestMasthead name={data.restaurantName} logoKey={data.logoKey} size="sm" />

  {#if pickRefused && failMessage}
    <Alert.Root variant="destructive" class="mt-6">
      <CircleAlertIcon />
      <Alert.Description>{failMessage}</Alert.Description>
    </Alert.Root>
  {/if}

  {#if choosing}
    <h1
      bind:this={choiceHeading}
      tabindex="-1"
      class="mt-5 px-2 text-center font-display text-[2.25rem] text-balance outline-none"
    >
      {heading}
    </h1>
    <p class="mt-3 mb-4 text-center text-small text-pretty text-muted-foreground">
      {gifts.length} gifts to choose from. Pick one, then use it {doors}.
    </p>
  {/if}

  <div class={['flex flex-col gap-3', choosing ? 'mt-2' : 'mt-6']}>
    {#each gifts as gift, index (gift.id)}
      <GiftTicket
        gift={{ ...gift, redeemedAt: choosing ? null : data.redeemedAt }}
        canRedeemInStore={data.canRedeemInStore}
        callPhone={data.callPhone}
        timezone={data.timezone}
        anchor={live?.id === gift.id ? live.anchor : null}
        {now}
        {locked}
        failMessage={failedGift === gift.id ? failMessage : null}
        number={choosing ? index + 1 : null}
        setSize={choosing ? gifts.length : null}
        choice={choosing ? (selected?.id === gift.id ? 'selected' : 'open') : null}
        folded={selected !== null && selected.id !== gift.id}
        onChoose={() => (selectedId = gift.id)}
        onChange={unchoose}
        heading={choosing ? null : heading}
        onRedeemed={(id, ageMs) => (live = { id, anchor: { clientMs: Date.now(), ageMs } })}
      />
    {/each}
  </div>

  <!-- Once the gift is spent, one ask: a friend, filled in the ink as the
       screen's lamp, then a review as the outline door. With no referral to
       offer, the review is the lamp. -->
  {#if data.refer && afterward}
    <ReferFriend
      code={data.refer.code}
      reward={data.refer.reward}
      restaurantName={data.restaurantName}
    />
  {/if}

  {#if data.hasReview && afterward}
    <Button
      href={reviewHref}
      size="guest"
      variant={data.refer ? 'guest-outline' : 'default'}
      class="mt-3 w-full"
    >
      Leave a Google review
    </Button>
  {/if}

  <!-- The demo hands the reader on to the owner's side only once the gift is spent. -->
  {#if data.isDemo && redeemed && !choosing}
    <Button
      href="/demo/dashboard"
      size="guest"
      variant={data.hasReview || data.refer ? 'guest-outline' : 'default'}
      class="mt-3 w-full"
    >
      See the owner dashboard
      <ArrowRightIcon data-icon="inline-end" />
    </Button>
  {/if}
</GuestPage>
