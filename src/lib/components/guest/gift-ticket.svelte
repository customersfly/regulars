<script lang="ts">
  import { enhance, type SubmitFunction } from '$app/forms';
  import { refreshAll } from '$app/navigation';
  import { countdown, isLive, remainingMs, type LiveAnchor } from '#lib/redeem-window.js';
  import { formatPhone } from '#lib/format.js';
  import { zonedDateFormat } from '#lib/wall-clock.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
  import Ticket from './ticket.svelte';
  import Stamp from './stamp.svelte';
  import ArrowUpRightIcon from '@lucide/svelte/icons/arrow-up-right';
  import CheckIcon from '@lucide/svelte/icons/check';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CopyIcon from '@lucide/svelte/icons/copy';
  import PhoneIcon from '@lucide/svelte/icons/phone';
  import StoreIcon from '@lucide/svelte/icons/store';

  // One gift on a guest's offer, printed as a ticket (`ticket.svelte`). The
  // gift in hand is filled with the restaurant's ink (the page's lamp) and
  // carries its code and doors on the stub; a gift still on offer is white
  // stock the whole of which is its Choose button; a spent one is white stock,
  // stamped. Choosing (`choice`) is page state and writes nothing; the pick is
  // the first door tapped. Every door is a POST: a GET that stamped a click
  // would count a scanner as a guest. The call door's enhanced submit dials
  // from inside the tap (the only place a browser launches tel: from); without
  // scripts its stamp still lands, and the printed number is the link.
  interface Gift {
    id: string;
    description: string;
    promoCode: string | null;
    canOrderOnline: boolean;
    /** ISO instant, for the stamp's date; null while unredeemed. */
    redeemedAt: string | null;
  }

  let {
    gift,
    canRedeemInStore,
    callPhone,
    timezone,
    anchor,
    now,
    failMessage,
    number,
    setSize,
    choice,
    folded = false,
    locked,
    onChoose,
    onChange,
    heading,
    onRedeemed
  }: {
    gift: Gift;
    /** Whether this restaurant has a counter at all. */
    canRedeemInStore: boolean;
    /** The number the call door dials (E.164), or null for no call door. The same on every gift. */
    callPhone: string | null;
    /** The restaurant's zone, for the stamp's date. */
    timezone: string;
    /** This gift's redemption mapped onto the device clock, once it has one. */
    anchor: LiveAnchor | null;
    /** The page's shared tick, so one interval drives every live ticket. */
    now: number;
    /** A refusal that named this gift, and no other. */
    failMessage?: string | null;
    /** The printed gift number in a set, and the set's size. */
    number: number | null;
    setSize: number | null;
    /** Null when there is nothing to choose; otherwise where this ticket stands. */
    choice: 'open' | 'selected' | null;
    /** Another gift in the set is selected, so this one folds to a single row. */
    folded?: boolean;
    /** A redemption is in flight, so no other gift may be taken up. */
    locked: boolean;
    onChoose: () => void;
    /** Puts the selection back, so every gift offers its Choose button again. */
    onChange: () => void;
    /** The state line printed over a ticket that stands alone ("Your pick"). */
    heading: string | null;
    /** The redemption landed; the page owns the anchors so the shared ticker sees them. */
    onRedeemed: (giftId: string, ageMs: number) => void;
  } = $props();

  let ticket = $state<HTMLElement>();
  let confirmOpen = $state(false);
  let submitting = $state(false);
  let copied = $state(false);
  let copyFailed = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;

  // Follows the anchor too: the redemption is real before the re-fetch lands.
  let redeemed = $derived(anchor !== null || gift.redeemedAt !== null);
  let liveVisible = $derived(isLive(anchor, now));
  let remaining = $derived(anchor ? countdown(remainingMs(anchor, now)) : '0:00');

  /** Spent and past its window: white stock, stamped. */
  let settled = $derived(redeemed && !liveVisible);
  /** The gift in hand, filled with the restaurant's ink. */
  let filled = $derived(!settled && choice !== 'open');

  // A ticket that stands alone is the page's h1; in a set, the page's
  // "Pick your gift" is, and each gift is an h2 under it.
  let headingTag = $derived(choice === null ? 'h1' : 'h2');
  // Named in sentence case with a colon: the printed caps would be read as
  // capitals, and a hidden colon beside a block reads with a stray space.
  let headingName = $derived(heading ? `${heading}: ${gift.description}` : undefined);
  /** "No. 1 of 3", printed on a ticket in a set. */
  let serial = $derived(number !== null && setSize ? `No. ${number} of ${setSize}` : null);

  let anchoredAt = $derived(anchor ? new Date(anchor.clientMs - anchor.ageMs) : null);
  // Device-local on purpose, so it agrees with the phone staff are looking at.
  let confirmedTime = $derived(
    anchoredAt?.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) ?? null
  );
  // The stamp's date, in the restaurant's zone.
  let day = $derived(
    zonedDateFormat(timezone, { month: 'short', day: 'numeric', year: 'numeric' })
  );
  let redeemedOn = $derived.by(() => {
    const at = gift.redeemedAt ? new Date(gift.redeemedAt) : anchoredAt;
    return at ? day.format(at) : null;
  });

  // The first door is filled in the paper's cream; any door after it is the
  // outline. Every door writes the pick.
  type Door = 'online' | 'call' | 'store';
  let doors = $derived(
    (
      [
        gift.canOrderOnline ? 'online' : null,
        callPhone ? 'call' : null,
        canRedeemInStore ? 'store' : null
      ] satisfies (Door | null)[]
    ).filter((door): door is Door => door !== null)
  );
  const variantOf = (door: Door) =>
    doors[0] === door ? ('guest-inverse' as const) : ('guest-inverse-outline' as const);
  let code = $derived(gift.promoCode);

  // How to use it, said once, on the ticket in hand, in the order the doors are
  // drawn. A gift with no code never mentions one.
  let usage = $derived.by(() => {
    const set = doors.join('+');
    switch (set) {
      case 'online+call+store':
        return code
          ? 'Order online or by phone with the code, or show this to staff on your next visit.'
          : 'Order online or by phone, or show this to staff on your next visit.';
      case 'online+call':
        return code
          ? 'Order online with the code at checkout, or call and give the code.'
          : 'Order online or by phone to use it.';
      case 'online+store':
        return code
          ? 'Order online with the code at checkout, or show this to staff on your next visit.'
          : 'Order online, or show this to staff on your next visit.';
      case 'online':
        return code ? 'Order online with the code at checkout.' : 'Order online to use it.';
      case 'call+store':
        return code
          ? 'Call to order with the code, or show this to staff on your next visit.'
          : 'Call to order, or show this to staff on your next visit.';
      case 'call':
        return code ? 'Call to order and give the code.' : 'Call to order to use it.';
      default:
        return 'Show this to staff on your next visit. They’ll apply your gift.';
    }
  });

  /** Puts the code on the clipboard; false where the browser refuses. */
  async function writeCode(): Promise<boolean> {
    if (!code) return false;
    try {
      await navigator.clipboard.writeText(code);
      return true;
    } catch {
      return false;
    }
  }

  async function copyCode() {
    copyFailed = false;
    if (!(await writeCode())) {
      copyFailed = true;
      return;
    }
    copied = true;
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => (copied = false), 2000);
  }

  // Held while the staff screen shows, so the phone does not dim or lock while
  // the guest waits at the counter. A hidden page loses the lock, so it is
  // asked again on return. Where the browser has none, the screen behaves as
  // any page does.
  $effect(() => {
    if (!liveVisible || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let stopped = false;
    const request = async () => {
      try {
        const next = await navigator.wakeLock.request('screen');
        if (stopped) await next.release();
        else lock = next;
      } catch {
        // Refused (battery saver, no permission): the screen simply may dim.
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && (!lock || lock.released)) void request();
    };
    void request();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisibility);
      void lock?.release().catch(() => {});
    };
  });

  // The call door. The dial is here, inside the tap: a browser launches tel:
  // only from a gesture, so it cannot wait for the server (a pick refused from
  // a stale tab arrives with the dialer already open, which is accepted). The
  // page stays behind the dialer; on success the re-fetch shows the pick
  // alone, and a refusal has filled `form` before the re-fetch shuts the door.
  const trackCall: SubmitFunction = () => {
    if (callPhone) window.location.href = `tel:${callPhone}`;
    return async ({ result, update }) => {
      await update();
      if (result.type === 'failure') await refreshAll();
    };
  };

  const track: SubmitFunction = () => {
    submitting = true;
    return async ({ result, update }) => {
      submitting = false;
      // A dialog does not close itself when its action submits a form. The
      // anchor goes up before `update()`, so the staff screen does not wait on
      // the re-fetch; it carries the server's age, so latency shortens the
      // window rather than extending it.
      if (result.type === 'success') {
        confirmOpen = false;
        const age = result.data?.redeemedAgoMs;
        onRedeemed(gift.id, typeof age === 'number' ? age : 0);
      }
      await update();
      // `update()` re-fetches only on success; after a refusal the ticket must
      // stop offering a door that is shut.
      if (result.type === 'failure') await refreshAll();
    };
  };
</script>

{#snippet caps(text: string, tone: 'ink' | 'muted' | 'fill')}
  <span
    class={[
      'block text-[11px] leading-none font-bold tracking-[0.14em] uppercase',
      tone === 'muted' && 'text-muted-foreground',
      tone === 'ink' && 'text-primary-ink'
    ]}>{text}</span
  >
{/snippet}

<!-- The sheet's small ticket prints the code on a stub; a gift without one has no stub. -->
{#snippet codeStub()}
  <p class="flex items-baseline justify-between gap-3">
    {@render caps('Code', 'muted')}
    <span class="font-display text-lg tracking-[0.08em] break-all">{code}</span>
  </p>
{/snippet}

<!-- Focusable so choosing a gift can move focus here from its vanishing button. -->
<article bind:this={ticket} tabindex="-1" class="outline-none">
  <!-- Always mounted: a live region created together with its content is
       skipped by some screen readers. The countdown is a timer, not a status. -->
  <p role="status" class="sr-only">
    {anchor ? 'Gift redeemed. Show this screen to the member of staff serving you.' : ''}
  </p>
  <p role="status" class="sr-only">
    {copied ? 'Code copied' : copyFailed ? `Couldn’t copy. Your code is ${code}.` : ''}
  </p>

  {#if liveVisible}
    <!-- The screen for staff: the instruction, the gift and its code, and a
         visibly counting number, which a screenshot cannot fake. -->
    <Ticket tone="filled">
      <div class="flex flex-col items-center gap-4 text-center">
        <svelte:element
          this={headingTag}
          aria-label="Show this to staff: {gift.description}"
          class="flex flex-col items-center gap-2.5"
        >
          <span class="text-[1.375rem] leading-tight font-bold">Show this to staff</span>
          <span class="font-display text-[min(2.25rem,10vw)] text-balance">{gift.description}</span>
        </svelte:element>
        {#if code}
          <p
            class="flex max-w-full flex-col items-center gap-1.5 rounded-xl bg-primary-foreground px-5 pt-2.5 pb-2 text-primary"
          >
            <span class="text-[11px] leading-none font-bold tracking-[0.14em] uppercase">Code</span>
            <span class="min-w-0 font-display text-2xl tracking-[0.08em] [overflow-wrap:anywhere]"
              >{code}</span
            >
          </p>
        {/if}
      </div>
      {#snippet stub()}
        <div class="flex flex-col items-center gap-3 pt-2 text-center">
          <!-- role="timer" is implicitly aria-live="off". Sized to the phone, up to 8.5rem. -->
          <p role="timer" class="font-display text-[min(8.5rem,28vw)] leading-[0.8] tabular-nums">
            {remaining}<span class="sr-only"> left on screen</span>
          </p>
          <p class="text-caption">
            Redeemed at <span class="tabular-nums">{confirmedTime}</span> · on screen for ten&nbsp;minutes
          </p>
        </div>
      {/snippet}
    </Ticket>
  {:else if settled}
    <Ticket>
      <svelte:element this={headingTag} aria-label={headingName} class="flex flex-col gap-2">
        {#if heading}{@render caps(heading, 'muted')}{/if}
        <span class="font-display text-[2rem] text-balance text-primary-ink">
          {gift.description}
        </span>
      </svelte:element>
      {#snippet stub()}
        <div class="flex items-center justify-between gap-4">
          <p class="text-small leading-snug text-pretty">We hope it was delicious.</p>
          <Stamp label="Enjoyed" detail={redeemedOn} class="-my-1 me-1" />
        </div>
      {/snippet}
    </Ticket>
  {:else if folded}
    <!-- Another gift is in hand: this one waits as a single row beside it. -->
    <div
      class="paper-card relative flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 focus-ring-within"
    >
      {#if number !== null}
        <span class="font-display text-xl text-primary-ink" aria-hidden="true">{number}</span>
      {/if}
      <svelte:element
        this={headingTag}
        class="min-w-[min(12rem,100%)] flex-1 text-base leading-snug font-bold text-pretty"
      >
        {gift.description}
      </svelte:element>
      {#if !locked}
        <button
          type="button"
          class="ms-auto shrink-0 text-sm font-bold text-primary-ink underline underline-offset-4 outline-none after:absolute after:inset-0 after:rounded-3xl after:content-['']"
          onclick={() => {
            onChoose();
            ticket?.focus();
          }}
        >
          Choose instead<span class="sr-only">: {gift.description}</span>
        </button>
      {/if}
    </div>
  {:else if choice === 'open'}
    <!-- The whole ticket is the Choose button, laid over it; the pill on the
         stub is its printed label. -->
    <Ticket class="group">
      <svelte:element
        this={headingTag}
        class="font-display text-[1.625rem] text-balance text-primary-ink"
      >
        {gift.description}
      </svelte:element>
      {#snippet stub()}
        <div class="flex min-h-11 items-center justify-between gap-3">
          {#if serial}{@render caps(serial, 'muted')}{/if}
          {#if !locked}
            <span
              aria-hidden="true"
              class="inline-flex h-11 items-center rounded-xl border-2 border-primary-ink px-5 text-base font-bold text-primary-ink group-hover:bg-primary/10"
            >
              Choose
            </span>
          {/if}
        </div>
      {/snippet}
      {#snippet overlay()}
        {#if !locked}
          <button
            type="button"
            class="absolute inset-0 cursor-pointer rounded-3xl"
            onclick={() => {
              onChoose();
              ticket?.focus();
            }}
          >
            <span class="sr-only">Choose: {gift.description}</span>
          </button>
        {/if}
      {/snippet}
    </Ticket>
  {:else}
    <!-- The gift in hand: filled, the screen's lamp. -->
    <Ticket tone="filled">
      <div class="flex flex-col gap-3">
        {#if choice === 'selected'}
          <!-- The selection is page state: Change sits by the serial, where it was made. -->
          <div class="-my-3 flex items-center justify-between gap-3">
            {#if serial}{@render caps(serial, 'fill')}{/if}
            <button
              type="button"
              class="-me-2 inline-flex min-h-11 items-center px-2 text-sm font-bold underline underline-offset-4"
              onclick={onChange}
            >
              Change<span class="sr-only"> gift</span>
            </button>
          </div>
        {/if}
        <svelte:element
          this={headingTag}
          aria-label={choice === 'selected' ? undefined : headingName}
          class="flex flex-col gap-2"
        >
          {#if choice !== 'selected' && heading}
            {@render caps(heading, 'fill')}
          {/if}
          <span class="font-display text-[1.75rem] text-balance">{gift.description}</span>
        </svelte:element>
        <p class="text-small leading-snug text-pretty">{usage}</p>
      </div>
      {#snippet stub()}
        <div class="flex flex-col gap-3">
          {#if code}
            <div class="flex flex-col gap-1.5">
              <!-- Tap to copy: the code travels with the guest to checkout. -->
              <button
                type="button"
                class="flex w-full flex-col gap-1.5 rounded-xl bg-primary-foreground px-4 pt-3 pb-2.5 text-left text-primary"
                aria-label="Copy code {code}"
                onclick={copyCode}
              >
                <span class="flex items-center justify-between gap-3">
                  <span class="text-[11px] leading-none font-bold tracking-[0.14em] uppercase">
                    Code
                  </span>
                  <span class="inline-flex items-center gap-1.5 text-sm leading-none font-bold">
                    {#if copied}
                      <CheckIcon class="size-4" aria-hidden="true" />
                      Copied
                    {:else}
                      <CopyIcon class="size-4" aria-hidden="true" />
                      Copy
                    {/if}
                  </span>
                </span>
                <!-- The code has the chip's full width to itself, so a long one still fits. -->
                <span class="font-display text-2xl tracking-[0.08em] [overflow-wrap:anywhere]">
                  {code}
                </span>
              </button>
              {#if copyFailed}
                <!-- Visible as well as announced: the guest can still copy it by eye. -->
                <p class="text-caption text-pretty" aria-hidden="true">
                  Couldn’t copy. Your code is {code}.
                </p>
              {:else if gift.canOrderOnline || callPhone}
                <p class="text-caption text-pretty">Tap the code to copy it before you order.</p>
              {/if}
            </div>
          {/if}

          {#if choice === 'selected'}
            <!-- Above the doors, where the decision is made: the first door tapped writes the pick for good. -->
            <p class="text-caption text-pretty">
              Using this gift makes it your pick, and the others go away.
            </p>
          {/if}

          <div class="flex flex-col gap-2">
            {#if gift.canOrderOnline}
              <!-- No `use:enhance`: the redirect leaves the origin and goto() refuses.
                   The code is also copied on the way out, best effort; the native POST goes ahead regardless. -->
              <form method="post" action="?/online" onsubmit={() => void writeCode()}>
                <input type="hidden" name="item" value={gift.id} />
                <Button type="submit" size="guest" variant={variantOf('online')} class="w-full">
                  <ArrowUpRightIcon data-icon="inline-start" />
                  Order online
                </Button>
              </form>
            {/if}

            {#if callPhone}
              <!-- A native form like the online door, so a tap before hydration still stamps
                   and picks; `trackCall` dials from inside the tap. The printed number is a
                   tel: link that submits the same form, so a tap on it is stamped too; without
                   scripts its href dials on its own. -->
              <form
                method="post"
                action="?/call"
                use:enhance={trackCall}
                class="flex flex-col gap-1.5"
              >
                <input type="hidden" name="item" value={gift.id} />
                <Button type="submit" size="guest" variant={variantOf('call')} class="w-full">
                  <PhoneIcon data-icon="inline-start" />
                  Call to order
                </Button>
                <a
                  href="tel:{callPhone}"
                  class="self-center text-caption underline underline-offset-4"
                  onclick={(event) => {
                    event.preventDefault();
                    event.currentTarget.closest('form')?.requestSubmit();
                  }}
                >
                  {formatPhone(callPhone)}
                </a>
              </form>
            {/if}

            {#if canRedeemInStore}
              <AlertDialog.Root bind:open={confirmOpen}>
                <AlertDialog.Trigger>
                  {#snippet child({ props })}
                    <Button {...props} size="guest" variant={variantOf('store')} class="w-full">
                      <StoreIcon data-icon="inline-start" />
                      Redeem in store
                    </Button>
                  {/snippet}
                </AlertDialog.Trigger>
                <AlertDialog.Content size="sheet" class="rounded-4xl p-5 pt-6 ring-0">
                  <!-- The gift being used, printed small, so the question names it. -->
                  <Ticket size="sm" stub={code ? codeStub : undefined}>
                    {@render caps('Your gift', 'muted')}
                    <p class="mt-1.5 text-lg leading-snug font-bold text-pretty text-primary-ink">
                      {gift.description}
                    </p>
                  </Ticket>
                  <AlertDialog.Header
                    class="place-items-center gap-1.5 pt-1 text-center sm:place-items-start sm:text-left"
                  >
                    <AlertDialog.Title class="text-3xl text-balance"
                      >Redeem this gift in store?</AlertDialog.Title
                    >
                    <AlertDialog.Description class="leading-[1.45] text-pretty">
                      Only do this <span class="font-semibold text-foreground"
                        >in front of a member of staff</span
                      >. It uses this one-time gift for good and can’t be undone. You’ll have
                      ten&nbsp;minutes on screen to show them.
                    </AlertDialog.Description>
                  </AlertDialog.Header>

                  {#if failMessage}
                    <Alert.Root variant="destructive">
                      <CircleAlertIcon />
                      <Alert.Description>{failMessage}</Alert.Description>
                    </Alert.Root>
                  {/if}

                  <!-- Stacked at every width: both are thumb-sized doors. -->
                  <AlertDialog.Footer class="gap-2 pt-0 sm:flex-col-reverse">
                    <AlertDialog.Cancel size="guest" variant="guest-outline" class="w-full">
                      Not yet
                    </AlertDialog.Cancel>
                    <!-- Inside `Content`, which is portalled: a button here is in no form that wraps the dialog. -->
                    <form method="post" action="?/redeem" use:enhance={track} class="w-full">
                      <input type="hidden" name="item" value={gift.id} />
                      <Button type="submit" size="guest" class="w-full" pending={submitting}>
                        {#if submitting}<Spinner />{/if}
                        Yes, staff are watching
                      </Button>
                    </form>
                  </AlertDialog.Footer>
                </AlertDialog.Content>
              </AlertDialog.Root>
            {/if}
          </div>
        </div>
      {/snippet}
    </Ticket>
  {/if}
</article>
