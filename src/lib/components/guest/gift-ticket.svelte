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

  /**
   * One gift on a guest's offer, drawn as the ticket it is: the gift above a
   * perforated tear line, its doors on the stub below. After "Redeem in store"
   * the stub becomes the screen for staff — one large countdown and nothing
   * else — and after the window closes it settles to a stamped, spent stub.
   *
   * A component because an offer carries a gift per welcome offer
   * (decisions.md §52) and the page draws one of these each. A guest holding
   * one sees exactly the page this was extracted from: the `masthead` snippet
   * and the `letterhead` are where the mark and the restaurant's name go in
   * that case, and a set puts them above the stack and numbers each ticket
   * instead.
   *
   * While the guest is still choosing, a ticket does not offer its doors
   * straight away. `choice` is `'open'` until the guest chooses it — the stub
   * holds one "Choose this gift" button and the code stays hidden — and
   * `'selected'` once they have, when the doors appear with a line saying that
   * using one makes this the pick. Choosing writes nothing: the pick is still
   * the first door tapped, in the server's conditional UPDATE. The page owns
   * which ticket is selected, because choosing one collapses the others.
   *
   * Every door is a POST. Mail clients, link scanners and hover preloads all
   * GET, and a GET that stamped a click would count a scanner as a guest.
   */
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
    /**
     * The redemption landed. The page owns the anchors, because the shared
     * ticker has to see them: the age is the server's, mapped onto this
     * device's clock at the moment the response arrived.
     */
    onRedeemed: (giftId: string, ageMs: number) => void;
  } = $props();

  let confirmOpen = $state(false);
  let submitting = $state(false);

  // Follows the anchor rather than `gift.redeemedAt` directly: the redemption
  // is real the moment the action succeeds, and the ticket must say so even if
  // the post-action re-fetch is still in flight (or failed).
  let redeemed = $derived(anchor !== null || gift.redeemedAt !== null);
  let liveVisible = $derived(isLive(anchor, now));
  let remaining = $derived(anchor ? countdown(remainingMs(anchor, now)) : '0:00');

  // A code is something to type at checkout, so it is shown only on a ticket
  // whose doors are showing — or were, once it is spent. Three codes on three
  // unchosen tickets read as three gifts to use.
  let showCode = $derived(Boolean(gift.promoCode) && choice !== 'open');

  // Device-local on purpose: staff and guest are in the same room, and this
  // renders only after hydration. Derived from the anchor, not the server's
  // epoch ms, so it agrees with the clock on the phone staff are looking at.
  let confirmedTime = $derived(
    anchor
      ? new Date(anchor.clientMs - anchor.ageMs).toLocaleTimeString([], {
          hour: 'numeric',
          minute: '2-digit'
        })
      : null
  );

  // The settled badge's date, in the restaurant's zone like every stored date
  // the guest is shown. The stored instant when the re-fetch has landed; the
  // anchor's arithmetic while it has not.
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
      // The dialog no longer closes itself once its action submits a form, so
      // close it here on success. The anchor is handed up from the device clock
      // at the moment the response arrived — the staff screen must not wait on
      // the load re-fetch `update()` starts — and carries the server-computed
      // age, so latency shortens the window instead of quietly extending it.
      if (result.type === 'success') {
        confirmOpen = false;
        const age = result.data?.redeemedAgoMs;
        onRedeemed(gift.id, typeof age === 'number' ? age : 0);
      }
      await update();
      // `update()` only re-fetches load data on success; after a refusal the
      // ticket must stop offering a door that is shut, so re-fetch here. A 409
      // means somebody redeemed it already and the fresh data settles it; on a
      // 429 the gift is untouched and the dialog stays open showing the message.
      if (result.type === 'failure') await invalidateAll();
    };
  }
</script>

<!-- `overflow-hidden` is what turns the two notch circles into cut-outs in the
     card's edge. The id and tabindex let the page move focus here when the
     guest chooses this gift, since the button they pressed is replaced. -->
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
      <!-- The printed number in the corner of a ticket from a book of them.
           Readers get the count in words; the "No." is for the eye. -->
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

    <!-- Spent, the gift steps back to the muted ink rather than a faded amber:
         a half-opacity amber was about 2:1 and unreadable to the staff member
         the stub is shown to. -->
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
        <!-- The rubber stamp lands across the gift itself, the way a stamp lands
             on a spent ticket — never over the code or the line that says when. -->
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
        <!-- Struck through once spent, so it does not read as a code to use. -->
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
    <!-- Always mounted so assistive tech reliably announces the text when it
         appears — a live region created together with its content is skipped by
         some screen readers. The message is stable on purpose: the per-second
         countdown below is a timer, not a status, and must not be re-announced
         on every tick. -->
    <p role="status" class="sr-only">
      {anchor ? 'Gift redeemed — show this screen to the member of staff serving you.' : ''}
    </p>

    {#if liveVisible}
      <!-- The screen for staff. One huge number that is visibly counting: a
           screenshot shows a frozen one, the live page ticks down. -->
      <div class="flex w-full flex-col items-center gap-3 rounded-2xl bg-primary/10 px-6 py-6">
        <CircleCheckIcon class="size-10 text-primary-ink" />
        <!-- role="timer" is implicitly aria-live="off": the tick is for the
             eyes of staff, and screen readers already got the one-time
             announcement above. -->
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
          Redeemed at {confirmedTime} — show this screen to the member of staff serving you.
        </p>
      </div>
    {:else if redeemed}
      <!-- One sentence: the heading says it was enjoyed and the stamp says it
           is spent, so the stub only has to say when. -->
      <p class="text-sm text-muted-foreground">
        Used{redeemedOn ? ` on ${redeemedOn}` : ''}. We hope it was delicious.
      </p>
    {:else if choice === 'open'}
      <!-- Choosing is a page state, not a write: nothing reaches the server
           until a door on the chosen ticket is tapped. -->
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
          Show this to staff on your next visit — they'll apply your gift.
        {/if}
      </p>

      {#if choice === 'selected'}
        <!-- The one warning the choice needs, *above* the doors it is about:
             the first door tapped writes the pick for good (decisions.md §52),
             so it has to be read before the tap, not found under it. -->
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

      <!-- Two doors are drawn at equal weight. The page cannot know whether
           the guest is at the table or on the sofa, and a filled "Order online"
           over an outline "Redeem in store" decided for them — the bright one
           is the thumb's target, it leaves the site, and it writes the pick. One
           door alone keeps the fill, since there is nothing to choose between. -->
      {@const twoDoors = gift.canOrderOnline && canRedeemInStore}
      <div class="flex w-full flex-col items-center gap-3">
        {#if gift.canOrderOnline}
          <!-- A plain form on purpose: the action answers with a redirect to
               the restaurant's own site, and `enhance` would hand that to
               `goto()`, which refuses to leave this origin. -->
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
                  >. It uses this one-time gift for good and can't be undone — staff will want to
                  see the screen that follows.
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
                <!-- Inside `Content`: it is portalled to the end of the
                     document, so a button in here is in no form that wraps the
                     dialog. Closed from the callback above. -->
                <form method="post" action="?/redeem" use:enhance={track} class="w-full sm:w-auto">
                  <input type="hidden" name="item" value={gift.id} />
                  <Button type="submit" size="guest" class="w-full" disabled={submitting}>
                    {#if submitting}<Spinner />{/if}
                    Yes — staff are watching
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
  /* The perforation: a dashed rule with a semicircle bitten out of each edge.
     The notches are painted in the page backdrop's colour and clipped by the
     card's overflow, so they read as cut-outs rather than as circles on top. */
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
