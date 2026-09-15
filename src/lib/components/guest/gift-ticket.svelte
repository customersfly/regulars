<script lang="ts">
  import { enhance } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import { countdown, isLive, remainingMs, type LiveAnchor } from '$lib/redeem-window';
  import { zonedDateFormat } from '$lib/wall-clock';
  import MenuRule from './menu-rule.svelte';
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import StoreIcon from '@lucide/svelte/icons/store';
  import type { Snippet } from 'svelte';

  // One gift on a guest's offer, drawn as a ticket: the gift above a tear line,
  // its doors on the stub below. Choosing (`choice`) is page state and writes
  // nothing; the pick is the first door tapped. Every door is a POST: a GET
  // that stamped a click would count a scanner as a guest.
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
    letterhead = null,
    number = null,
    setSize = null,
    choice = null,
    onChoose,
    onChange,
    heading = null,
    masthead,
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
    /** The restaurant's name above a lone ticket's heading. */
    letterhead?: string | null;
    /** The printed ticket number in a set, and the set's size for readers. */
    number?: number | null;
    setSize?: number | null;
    /** Null when there is nothing to choose; otherwise where this ticket stands. */
    choice?: 'open' | 'selected' | null;
    onChoose?: () => void;
    /** Puts the selection back, so every gift offers its Choose button again. */
    onChange?: () => void;
    heading?: string | null;
    masthead?: Snippet;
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

<!-- `overflow-hidden` clips the notch circles into cut-outs. The id and tabindex
     let the page move focus here when the Choose button is replaced. -->
<article
  id="gift-{gift.id}"
  tabindex="-1"
  class={[
    'paper-card overflow-hidden text-center outline-none',
    liveVisible && 'ring-2 ring-primary'
  ]}
>
  <header class="relative px-6 pt-9 pb-7 sm:px-10">
    {#if number !== null}
      <p class="absolute top-3 right-5 font-display text-sm text-muted-foreground">
        <span aria-hidden="true">No. {number}</span>
        <span class="sr-only">Gift {number}{setSize ? ` of ${setSize}` : ''}</span>
      </p>
    {/if}

    {@render masthead?.()}

    {#if letterhead}
      <p class="mb-3 text-[11px] font-semibold tracking-[0.3em] text-primary-ink uppercase">
        {letterhead}
      </p>
    {/if}

    {#if heading}
      <h1 class="font-display text-2xl leading-tight text-balance sm:text-3xl">{heading}</h1>
      <MenuRule class="mx-auto my-5 max-w-32" />
    {/if}

    <!-- Spent, the gift steps back to the muted ink: half-opacity amber was ~2:1. -->
    <div class="relative">
      <p
        class={[
          'font-display text-3xl leading-[1.1] text-balance italic sm:text-4xl',
          redeemed && !liveVisible ? 'text-muted-foreground' : 'text-primary-ink'
        ]}
      >
        {gift.description}
      </p>
      {#if redeemed && !liveVisible}
        <span
          class="stamp pointer-events-none absolute top-1/2 left-1/2 font-display text-3xl font-bold tracking-[0.22em] text-primary-ink uppercase"
          aria-hidden="true"
        >
          Redeemed
        </span>
      {/if}
    </div>
    {#if showCode}
      <p class="mt-4 text-sm text-muted-foreground">
        {liveVisible ? 'Code for the till' : 'Code'}
        <span
          class={[
            'ms-1.5 rounded-md bg-muted px-2 py-1 font-mono text-base font-semibold tracking-wider',
            redeemed && !liveVisible
              ? 'text-muted-foreground line-through decoration-2'
              : 'text-foreground'
          ]}>{gift.promoCode}</span
        >
      </p>
    {/if}
  </header>

  <div class="tear" role="presentation"></div>

  <div class="relative flex flex-col items-center gap-5 px-6 pt-7 pb-8 sm:px-10">
    <!-- Always mounted: a live region created together with its content is
         skipped by some screen readers. The countdown is a timer, not a status. -->
    <p role="status" class="sr-only">
      {anchor ? 'Gift redeemed. Show this screen to the member of staff serving you.' : ''}
    </p>

    {#if liveVisible}
      <!-- The screen for staff: a visibly counting number, which a screenshot cannot fake. -->
      <div class="flex w-full flex-col items-center gap-3 rounded-2xl bg-primary/10 px-6 py-6">
        <CircleCheckIcon class="size-10 text-primary-ink" />
        <!-- role="timer" is implicitly aria-live="off". -->
        <p
          role="timer"
          class="font-display text-7xl leading-none font-semibold tracking-tight tabular-nums sm:text-8xl"
        >
          {remaining}
        </p>
        <p class="text-[11px] font-semibold tracking-[0.3em] text-primary-ink uppercase">
          left to redeem
        </p>
        <p class="text-sm text-muted-foreground">
          Redeemed at {confirmedTime}. Show this screen to the member of staff serving you.
        </p>
      </div>
    {:else if redeemed}
      <p class="text-sm text-muted-foreground">
        Used{redeemedOn ? ` on ${redeemedOn}` : ''}. We hope it was delicious.
      </p>
    {:else if choice === 'open'}
      <Button size="guest" variant="outline" class="w-full" onclick={() => onChoose?.()}>
        Choose this gift
      </Button>
    {:else}
      <p class="text-sm text-muted-foreground">
        {#if gift.canOrderOnline && canRedeemInStore}
          Order online with the code at checkout, or show this to staff on your next visit.
        {:else if gift.canOrderOnline}
          Order online with the code at checkout.
        {:else}
          Show this to staff on your next visit. They'll apply your gift.
        {/if}
      </p>

      {#if choice === 'selected'}
        <!-- Above the doors: the first door tapped writes the pick for good. -->
        <p class="text-sm text-muted-foreground">
          Using this gift makes it your pick, and the others go away.
          <button
            type="button"
            class="ms-1 inline-flex min-h-11 items-center font-medium text-primary-ink underline underline-offset-4"
            onclick={() => onChange?.()}
          >
            Change<span class="sr-only"> gift</span>
          </button>
        </p>
      {/if}

      <!-- Two doors are drawn at equal weight: a filled one would decide for the guest. -->
      {@const twoDoors = gift.canOrderOnline && canRedeemInStore}
      <div class="flex w-full flex-col items-center gap-3">
        {#if gift.canOrderOnline}
          <!-- No `use:enhance`: the redirect leaves the origin and goto() refuses. -->
          <form method="post" action="?/online" class="w-full">
            <input type="hidden" name="item" value={gift.id} />
            <Button
              type="submit"
              size="guest"
              variant={twoDoors ? 'outline' : 'default'}
              class="w-full"
            >
              Order online
              <ArrowUpRightIcon />
            </Button>
          </form>
        {/if}

        {#if canRedeemInStore}
          <AlertDialog.Root bind:open={confirmOpen}>
            <AlertDialog.Trigger>
              {#snippet child({ props })}
                <Button
                  {...props}
                  size="guest"
                  variant={twoDoors ? 'outline' : 'default'}
                  class="w-full"
                >
                  <StoreIcon />
                  Redeem in store
                </Button>
              {/snippet}
            </AlertDialog.Trigger>
            <AlertDialog.Content>
              <AlertDialog.Header>
                <AlertDialog.Title>Redeem this gift in store?</AlertDialog.Title>
                <AlertDialog.Description>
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

              <AlertDialog.Footer>
                <AlertDialog.Cancel size="guest">Not yet</AlertDialog.Cancel>
                <!-- Inside `Content`, which is portalled: a button here is in no form that wraps the dialog. -->
                <form method="post" action="?/redeem" use:enhance={track} class="w-full sm:w-auto">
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
    {/if}

    {@render footer?.()}
  </div>
</article>

<style>
  /* The perforation: notches painted in the backdrop colour and clipped by the card's overflow. */
  .tear {
    position: relative;
    height: 0;
    border-top: 2px dashed oklch(0.2422 0.0181 44 / 0.18);
  }
  .tear::before,
  .tear::after {
    content: '';
    position: absolute;
    top: -15px;
    width: 28px;
    height: 28px;
    border-radius: 9999px;
    background: var(--background);
    border: 1px solid oklch(0.2422 0.0181 44 / 0.1);
  }
  .tear::before {
    left: -15px;
  }
  .tear::after {
    right: -15px;
  }

  .stamp {
    transform: translate(-50%, -50%) rotate(-10deg);
    padding: 0.2em 0.5em 0.2em 0.8em;
    border: 3px double currentColor;
    border-radius: 0.5rem;
    white-space: nowrap;
    opacity: 0.85;
    mix-blend-mode: multiply;
  }
</style>
