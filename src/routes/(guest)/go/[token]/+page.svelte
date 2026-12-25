<script lang="ts">
  import { tick } from 'svelte';
  import { afterNavigate, invalidateAll } from '$app/navigation';
  import { page } from '$app/state';
  import { listOr } from '#lib/format.js';
  import { reviewPath } from '#lib/guest-links.js';
  import { numberWord } from '#lib/offer-text.js';
  import { REDEEM_WINDOW_MS, isLive } from '#lib/redeem-window.js';
  import Seo from '#lib/components/seo.svelte';
  import GuestPage from '#lib/components/guest/guest-page.svelte';
  import Masthead from '#lib/components/guest/masthead.svelte';
  import GiftTicket, { type Door } from '#lib/components/guest/gift-ticket.svelte';
  import ReferFriend from '#lib/components/guest/refer-friend.svelte';
  import DemoStepper from '#lib/components/demo/demo-stepper.svelte';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import { callToOrder, orderOnline, redeemInStore } from './doors.remote';

  /**
   * The gift page: a ticket per gift while the guest is choosing, the pick alone afterwards.
   * Choosing is a link and writes nothing; the pick is the first door used. The page works
   * without scripts: the choice and the confirm step live in the query string.
   */
  let { data } = $props();

  let gifts = $derived(data.items);
  let choosing = $derived(gifts.length > 1);

  // The redemption on this device's clock, from the server's age, so a skewed phone clock
  // cannot move the countdown and a reload at the counter keeps it.
  let anchor = $derived(
    !choosing && data.redeemedAgoMs !== null && data.redeemedAgoMs < REDEEM_WINDOW_MS
      ? { clientMs: Date.now(), ageMs: data.redeemedAgoMs }
      : null,
  );

  // Ticks every second while the screen is live; the cleanup stops it when the window closes.
  let now = $state(Date.now());
  let live = $derived(isLive(anchor, now));
  $effect(() => {
    if (!live) return;
    now = Date.now();
    const id = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(id);
  });

  let redeemed = $derived(data.redeemedAt !== null);
  /** Spent and off the staff screen: the time to ask for a referral or a review. */
  let afterward = $derived(redeemed && !live && !choosing);

  // Read through `gifts`, so an id the page no longer draws selects nothing.
  let selectedId = $derived(choosing ? page.url.searchParams.get('gift') : null);
  let selected = $derived(gifts.find((g) => g.id === selectedId) ?? null);
  // The confirm step names its gift too, so the ticket in hand is the one asked about.
  let confirming = $derived(page.url.searchParams.has('redeem'));
  const chooseHref = (id: string) => `${page.url.pathname}?gift=${id}`;
  let changeHref = $derived(page.url.pathname);

  /** Which doors the set has, for the one sentence that explains the choice. */
  let doors = $derived(
    listOr(
      [
        gifts.some((g) => g.canOrderOnline) ? 'online' : null,
        data.callPhone ? 'by phone' : null,
        data.canRedeemInStore ? 'in store' : null,
      ].filter((door) => door !== null),
    ),
  );

  /** A single gift picked from several says so; one that was always alone does not. */
  let picked = $derived(!choosing && data.optionIds.length > 1);
  let title = $derived(choosing ? 'Pick your gift' : 'Your gift');
  let heading = $derived(
    live
      ? 'Show this to staff'
      : redeemed
        ? 'Your gift, enjoyed'
        : picked
          ? 'Your pick'
          : choosing && selected
            ? 'Your gift'
            : title,
  );
  /** The line under the heading while choosing: how many, or, once one is in hand, what next. */
  let choiceLine = $derived(
    selected
      ? `Use it ${doors}. Until you do, you can still choose ${gifts.length > 2 ? 'another one' : 'the other one'}.`
      : `${numberWord(gifts.length, { capital: true })} gifts to choose from. Pick one, then use it ${doors}.`,
  );

  // One refusal at a time, the last door's, above the tickets: a lost pick names a gift the
  // re-read no longer draws. Without scripts only the door posted has one.
  const FORMS = { online: orderOnline, call: callToOrder, store: redeemInStore };
  const DOORS = Object.values(FORMS);
  type DoorForm = (typeof DOORS)[number];
  /** A door's submit button for one gift: it posts that door's form, empty on the page, by id. */
  const post = (itemId: string) => (door: Door) => ({
    form: `door-${door}`,
    ...FORMS[door].fields.item.as('submit', itemId),
  });
  const refusalOf = (door: DoorForm) => door.fields.allIssues()?.[0]?.message ?? null;
  let lastDoor = $state<DoorForm | null>(DOORS.find((door) => refusalOf(door)) ?? null);
  let refusal = $derived(lastDoor ? refusalOf(lastDoor) : null);
  let alertElement = $state<HTMLElement | null>(null);

  /** A door's submit: a refusal shuts what it refused, so the page is read again. */
  const settle =
    (door: DoorForm) =>
    async ({ submit }: { submit: () => Promise<boolean> }) => {
      lastDoor = door;
      if (await submit()) return;
      await invalidateAll();
      await tick();
      alertElement?.focus();
    };

  // The choice moved: focus goes to the ticket now in hand, or back to the heading.
  let choiceHeading = $state<HTMLElement | null>(null);
  afterNavigate(({ from, to }) => {
    if (!from || from.url.pathname !== to?.url.pathname) return;
    const target = selected ? document.getElementById(`gift-${selected.id}`) : choiceHeading;
    target?.focus();
  });

  // The review link resolves the restaurant's URL from this token, so the URL stays out of the
  // page's data.
  let reviewHref = $derived(reviewPath(page.params.token ?? ''));
</script>

<Seo
  title="{title} from {data.restaurantName}"
  description="{title} from {data.restaurantName}."
  noindex
/>

<!-- The page's three doors, empty: each ticket's buttons post one by `form=`, naming their gift.
     The call door dials here, inside the tap: a browser opens tel: only from a gesture. -->
<form id="door-online" {...orderOnline.enhance(settle(orderOnline))}></form>
<form
  id="door-call"
  {...callToOrder.enhance(settle(callToOrder))}
  onsubmit={() => {
    if (data.callPhone) window.location.href = `tel:${data.callPhone}`;
  }}
></form>
<form id="door-store" {...redeemInStore.enhance(settle(redeemInStore))}></form>

<!-- The demo walkthrough passes its stepper here (`stepper` on GuestPage). -->
<GuestPage accent={data.accent}>
  {#snippet stepper()}
    {#if data.isDemo}
      <DemoStepper
        current="gift"
        done={redeemed ? 3 : 2}
        token={page.params.token ?? null}
        next={redeemed}
        tone="paper"
      />
    {/if}
  {/snippet}

  {#if data.isDemo}
    <p class="mb-6 text-center text-sm text-muted-foreground">
      This is the page your guest’s link opens, from the text, the email, or the signup screen.
    </p>
  {/if}

  <Masthead name={data.restaurantName} logoKey={data.logoKey} size="sm" />

  {#if refusal}
    <Alert.Root variant="destructive" class="mt-6" tabindex={-1} bind:ref={alertElement}>
      <CircleAlertIcon />
      <Alert.Description>{refusal}</Alert.Description>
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
      {choiceLine}
    </p>
  {/if}

  <div class={['flex flex-col gap-3', choosing ? 'mt-2' : 'mt-6']}>
    {#each gifts as gift, index (gift.id)}
      <GiftTicket
        gift={{ ...gift, redeemedAt: choosing ? null : data.redeemedAt }}
        canRedeemInStore={data.canRedeemInStore}
        callPhone={data.callPhone}
        timezone={data.timezone}
        anchor={choosing ? null : anchor}
        {now}
        number={choosing ? index + 1 : null}
        setSize={choosing ? gifts.length : null}
        choice={choosing ? (selected?.id === gift.id ? 'selected' : 'open') : null}
        folded={selected !== null && selected.id !== gift.id}
        heading={choosing ? null : heading}
        chooseHref={chooseHref(gift.id)}
        {changeHref}
        confirmHref="{chooseHref(gift.id)}&redeem"
        confirming={confirming && page.url.searchParams.get('gift') === gift.id}
        redeeming={redeemInStore.pending > 0}
        {refusal}
        post={post(gift.id)}
      />
    {/each}
  </div>

  <!-- Once the gift is spent, one ask: a friend, filled in the ink as the screen's lamp, then a
       review as the outline door. With no referral to offer, the review is the lamp. -->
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
      data-sveltekit-preload-data={false}
    >
      Leave a Google review
    </Button>
  {/if}
</GuestPage>
