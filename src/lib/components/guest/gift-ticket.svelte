<script lang="ts">
  import { enhance } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import { countdown, isLive, remainingMs, type LiveAnchor } from '$lib/redeem-window';
  import { zonedDateFormat } from '$lib/wall-clock';
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import StoreIcon from '@lucide/svelte/icons/store';
  import type { Snippet } from 'svelte';

  // One gift on a guest's offer. The gift in hand is a block filled with the
  // restaurant's ink; a gift still on offer is a white card with an outlined
  // Choose door; a spent one is a white card with a dated chip. Choosing
  // (`choice`) is page state and writes nothing; the pick is the first door
  // tapped. Every door is a POST: a GET that stamped a click would count a
  // scanner as a guest.
  interface Gift {
    id: string;
    description: string;
    promoCode: string | null;
    canOrderOnline: boolean;
    /** ISO instant, for the settled badge; null while unredeemed. */
    redeemedAt: string | null;
  }

  let {
    gift,
    canRedeemInStore,
    timezone,
    anchor = null,
    now,
    failMessage = null,
    number = null,
    setSize = null,
    choice = null,
    locked = false,
    onChoose,
    onChange,
    heading = null,
    footer,
    onRedeemed
  }: {
    gift: Gift;
    /** Whether this restaurant has a counter at all — the mode, per page. */
    canRedeemInStore: boolean;
    /** The restaurant's zone, for the settled date. */
    timezone: string;
    /** This gift's redemption mapped onto the device clock, once it has one. */
    anchor?: LiveAnchor | null;
    /** The page's shared tick, so one interval drives every live ticket. */
    now: number;
    /** A refusal that named *this* gift, and no other. */
    failMessage?: string | null;
    /** The printed gift number in a set, and the set's size for readers. */
    number?: number | null;
    setSize?: number | null;
    /** Null when there is nothing to choose; otherwise where this ticket stands. */
    choice?: 'open' | 'selected' | null;
    /** A redemption is in flight, so no other gift may be taken up. */
    locked?: boolean;
    onChoose?: () => void;
    /** Puts the selection back, so every gift offers its Choose button again. */
    onChange?: () => void;
    /** The line above the gift on a ticket that stands alone. */
    heading?: string | null;
    footer?: Snippet;
    /** The redemption landed; the page owns the anchors so the shared ticker sees them. */
    onRedeemed: (giftId: string, ageMs: number) => void;
  } = $props();

  let confirmOpen = $state(false);
  let submitting = $state(false);

  // Follows the anchor, not `gift.redeemedAt` alone: the redemption is real
  // before the post-action re-fetch lands.
  let redeemed = $derived(anchor !== null || gift.redeemedAt !== null);
  let liveVisible = $derived(isLive(anchor, now));
  let remaining = $derived(anchor ? countdown(remainingMs(anchor, now)) : '0:00');

  /** Spent and past its window: the quiet white card with the dated chip. */
  let settled = $derived(redeemed && !liveVisible);
  /** The gift in hand, filled with the restaurant's ink. */
  let filled = $derived(!settled && choice !== 'open');

  // Three codes on three unchosen tickets read as three gifts to use.
  let showCode = $derived(Boolean(gift.promoCode) && choice !== 'open');

  // Device-local on purpose, so it agrees with the phone staff are looking at.
  let confirmedTime = $derived(
    anchor
      ? new Date(anchor.clientMs - anchor.ageMs).toLocaleTimeString([], {
          hour: 'numeric',
          minute: '2-digit'
        })
      : null
  );

  // The settled badge's date, in the restaurant's zone.
  let day = $derived(
    zonedDateFormat(timezone, { month: 'short', day: 'numeric', year: 'numeric' })
  );
  let redeemedOn = $derived(
    gift.redeemedAt
      ? day.format(new Date(gift.redeemedAt))
      : anchor
        ? day.format(new Date(anchor.clientMs - anchor.ageMs))
        : null
  );

  /** How this gift is used, in one line. */
  let usage = $derived(
    gift.canOrderOnline && canRedeemInStore
      ? 'Order online with the code at checkout, or show this to staff on your next visit.'
      : gift.canOrderOnline
        ? 'Order online with the code at checkout.'
        : "Show this to staff on your next visit. They'll apply your gift."
  );

  // The first door a guest has is the filled one, in the paper's cream; a
  // second door beside it is the outline. Both still write the pick.
  let twoDoors = $derived(gift.canOrderOnline && canRedeemInStore);
  const FILLED_DOOR = 'w-full bg-primary-foreground text-primary hover:bg-primary-foreground/90';
  const OUTLINE_DOOR =
    'w-full border-2 border-primary-foreground bg-transparent text-primary-foreground hover:bg-primary-foreground/10';

  function track() {
    submitting = true;
    return async ({
      result,
      update
    }: {
      result: { type: string; data?: Record<string, unknown> };
      update: () => Promise<void>;
    }) => {
      submitting = false;
      // The dialog does not close itself once its action submits a form. The
      // anchor is handed up before `update()` so the staff screen does not wait
      // on the re-fetch; it carries the server's age, so latency shortens the
      // window rather than extending it.
      if (result.type === 'success') {
        confirmOpen = false;
        const age = result.data?.redeemedAgoMs;
        onRedeemed(gift.id, typeof age === 'number' ? age : 0);
      }
      await update();
      // `update()` only re-fetches on success; after a refusal the ticket must
      // stop offering a door that is shut.
      if (result.type === 'failure') await invalidateAll();
    };
  }
</script>

<!-- The id and tabindex let the page move focus here when a gift is chosen. -->
<article
  id="gift-{gift.id}"
  tabindex="-1"
  class={[
    'flex flex-col gap-3 rounded-[1.5rem] p-5 outline-none',
    filled ? 'bg-primary text-primary-foreground' : 'paper-card'
  ]}
>
  <!-- Always mounted: a live region created together with its content is
       skipped by some screen readers. The countdown is a timer, not a status. -->
  <p role="status" class="sr-only">
    {anchor ? 'Gift redeemed. Show this screen to the member of staff serving you.' : ''}
  </p>

  {#if liveVisible}
    <!-- The screen for staff: a visibly counting number, which a screenshot cannot fake. -->
    <div class="flex flex-col items-center gap-4 text-center">
      {#if heading}<p class="text-[13px] font-bold">{heading}</p>{/if}
      <p class="font-display text-[2.5rem] text-balance">{gift.description}</p>
      <!-- role="timer" is implicitly aria-live="off". -->
      <p role="timer" class="pt-3 pb-1 font-display text-[8.5rem] leading-[0.8]">
        {remaining}<span class="sr-only"> left to redeem</span>
      </p>
      <p class="text-base leading-[1.45]">
        Gift redeemed. Show this screen to the member of staff serving you.
      </p>
      <p class="text-[13px] opacity-85">
        Redeemed at {confirmedTime} · ten minutes on screen
      </p>
    </div>
  {:else if settled}
    <div class="flex flex-col items-center gap-4 text-center">
      {#if heading}<p class="text-[13px] font-bold text-muted-foreground">{heading}</p>{/if}
      <p class="font-display text-[2.5rem] text-balance text-muted-foreground">
        {gift.description}
      </p>
      <p
        class="inline-flex items-center gap-2 rounded-xl bg-muted px-4 py-2.5 text-sm font-bold text-foreground/70"
      >
        <CircleCheckIcon class="size-4" />
        Redeemed{redeemedOn ? ` · ${redeemedOn}` : ''}
      </p>
      <p class="text-[15px] leading-normal text-muted-foreground">We hope it was delicious.</p>
    </div>
  {:else}
    <div class="flex items-start justify-between gap-3">
      <div class="flex min-w-0 flex-col gap-1">
        {#if heading}
          <p class="text-[13px] font-bold {filled ? '' : 'text-muted-foreground'}">{heading}</p>
        {/if}
        <p class="font-display text-[1.625rem] text-balance {filled ? '' : 'text-primary-ink'}">
          {gift.description}
        </p>
        <p class="text-[13px] {filled ? 'opacity-85' : 'text-muted-foreground'}">{usage}</p>
      </div>
      {#if number !== null}
        <p class="font-display text-[1.625rem] {filled ? '' : 'text-primary-ink'}">
          <span aria-hidden="true">{number}</span>
          <span class="sr-only">Gift {number}{setSize ? ` of ${setSize}` : ''}</span>
        </p>
      {/if}
    </div>

    {#if choice === 'open'}
      {#if !locked}
        <Button
          size="guest"
          variant="outline"
          class="self-start border-2 border-primary bg-transparent px-5 text-primary-ink hover:bg-primary/10"
          onclick={() => onChoose?.()}
        >
          Choose<span class="sr-only">: {gift.description}</span>
        </Button>
      {/if}
    {:else}
      {#if showCode}
        <p
          class="flex items-center justify-between gap-3 rounded-xl bg-primary-foreground px-3.5 py-2.5 text-primary"
        >
          <span class="text-xs">{liveVisible ? 'Code for the till' : 'Code'}</span>
          <span class="font-display text-base tracking-[0.08em]">{gift.promoCode}</span>
        </p>
      {/if}

      <div class="flex flex-col gap-2">
        {#if gift.canOrderOnline}
          <!-- No `use:enhance`: the redirect leaves the origin and goto() refuses. -->
          <form method="post" action="?/online">
            <input type="hidden" name="item" value={gift.id} />
            <Button type="submit" size="guest" class={FILLED_DOOR}>
              <ArrowUpRightIcon />
              Order online
            </Button>
          </form>
        {/if}

        {#if canRedeemInStore}
          <AlertDialog.Root bind:open={confirmOpen}>
            <AlertDialog.Trigger>
              {#snippet child({ props })}
                <Button {...props} size="guest" class={twoDoors ? OUTLINE_DOOR : FILLED_DOOR}>
                  <StoreIcon />
                  Redeem in store
                </Button>
              {/snippet}
            </AlertDialog.Trigger>
            <!-- A sheet on the bottom edge: the guest is holding the phone one-handed. -->
            <AlertDialog.Content
              class="top-auto bottom-2.5 max-w-md translate-y-0 gap-3.5 rounded-[1.75rem] p-5 pt-6 ring-0 data-[size=default]:max-w-md data-[size=default]:sm:max-w-md"
            >
              <AlertDialog.Header>
                <AlertDialog.Title class="font-display text-3xl">
                  Redeem this gift in store?
                </AlertDialog.Title>
                <AlertDialog.Description class="text-[15px] leading-[1.45]">
                  Only do this <span class="font-semibold text-foreground"
                    >in front of a member of staff</span
                  >. It uses this one-time gift for good and can't be undone. Staff will want to see
                  the screen that follows.
                </AlertDialog.Description>
              </AlertDialog.Header>

              {#if failMessage}
                <Alert.Root variant="destructive">
                  <CircleAlertIcon />
                  <Alert.Description>{failMessage}</Alert.Description>
                </Alert.Root>
              {/if}

              <AlertDialog.Footer
                class="mx-0 mb-0 gap-2 rounded-none border-t-0 bg-transparent p-0 sm:flex-col-reverse sm:justify-stretch"
              >
                <AlertDialog.Cancel
                  size="guest"
                  class="w-full border-2 border-primary bg-transparent text-primary-ink hover:bg-primary/10"
                >
                  Not yet
                </AlertDialog.Cancel>
                <!-- Inside `Content`, which is portalled: a button here is in no form that wraps the dialog. -->
                <form method="post" action="?/redeem" use:enhance={track} class="w-full">
                  <input type="hidden" name="item" value={gift.id} />
                  <Button type="submit" size="guest" class="w-full" disabled={submitting}>
                    {#if submitting}<Spinner />{/if}
                    Yes, staff are watching
                  </Button>
                </form>
              </AlertDialog.Footer>
            </AlertDialog.Content>
          </AlertDialog.Root>
        {/if}
      </div>

      {#if choice === 'selected'}
        <!-- Below the doors: the first door tapped writes the pick for good. -->
        <p class="text-center text-[13px] opacity-85">
          Using this gift makes it your pick, and the others go away.
          <button
            type="button"
            class="ms-1 inline-flex min-h-8 items-center font-medium underline underline-offset-4"
            onclick={() => onChange?.()}
          >
            Change<span class="sr-only"> gift</span>
          </button>
        </p>
      {/if}
    {/if}
  {/if}

  {@render footer?.()}
</article>
