<script module lang="ts">
  export type Door = 'online' | 'call' | 'store';
  /** What a door's submit button carries: the form it posts and the gift as its value. */
  export type DoorButton = {
    type: 'submit';
    form: string;
    name: string;
    value?: string | number;
    'aria-invalid'?: boolean | 'true' | 'false';
  };
</script>

<script lang="ts">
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

  /**
   * One gift on a guest's offer, printed as a ticket. The gift in hand is filled with the
   * restaurant's ink (the page's lamp) and carries its code and doors on the stub; a gift still
   * on offer is white stock whose whole face is its Choose link; a spent one is white stock,
   * stamped. Choosing is a link (`?gift=`) and writes nothing: the pick is the first door used.
   * Every link and door works before scripts load; scripts add the copy chip, the dial inside
   * the tap and the confirm sheet.
   */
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
    number,
    setSize,
    choice,
    folded = false,
    heading,
    chooseHref,
    changeHref,
    confirmHref,
    confirming,
    redeeming,
    refusal,
    post,
  }: {
    gift: Gift;
    /** Whether this restaurant has a counter at all. */
    canRedeemInStore: boolean;
    /** The number the call door dials (E.164), or null for no call door. */
    callPhone: string | null;
    /** The restaurant's zone, for the stamp's date. */
    timezone: string;
    /** This gift's redemption mapped onto the device clock, while it has one. */
    anchor: LiveAnchor | null;
    /** The page's shared tick, so one interval drives the countdown. */
    now: number;
    /** The printed gift number in a set, and the set's size. */
    number: number | null;
    setSize: number | null;
    /** Null when there is nothing to choose; otherwise where this ticket stands. */
    choice: 'open' | 'selected' | null;
    /** Another gift in the set is selected, so this one folds to a single row. */
    folded?: boolean;
    /** The state line printed over a ticket that stands alone ("Your pick"). */
    heading: string | null;
    /** Where choosing this gift, and putting the choice back, lead. */
    chooseHref: string;
    changeHref: string;
    /** The confirm step as a page of its own, for a phone without scripts. */
    confirmHref: string;
    /** The page was opened at that step for this gift. */
    confirming: boolean;
    /** The in-store door's post is under way. */
    redeeming: boolean;
    /** The page's last refusal, repeated in the sheet, which covers the page. */
    refusal: string | null;
    /**
     * A door's submit button: it posts the page's form for that door by `form=`, with this
     * gift as its value, so one form per door serves every gift.
     */
    post: (door: Door) => DoorButton;
  } = $props();

  let confirmOpen = $state(false);
  let copied = $state(false);
  let copyFailed = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  let callButton = $state<HTMLButtonElement | null>(null);

  let liveVisible = $derived(isLive(anchor, now));
  let remaining = $derived(anchor ? countdown(remainingMs(anchor, now)) : '0:00');
  /** Spent and past its window: white stock, stamped. */
  let settled = $derived(gift.redeemedAt !== null && !liveVisible);

  // A ticket that stands alone is the page's h1; in a set the page's "Pick your gift" is, and
  // each gift is an h2 under it. Named in sentence case: the printed caps read as capitals.
  let headingTag = $derived(choice === null ? 'h1' : 'h2');
  let headingName = $derived(heading ? `${heading}: ${gift.description}` : undefined);
  /** "No. 1 of 3", printed on a ticket in a set. */
  let serial = $derived(number !== null && setSize ? `No. ${number} of ${setSize}` : null);

  let anchoredAt = $derived(anchor ? new Date(anchor.clientMs - anchor.ageMs) : null);
  // In the restaurant's zone, where the guest stands, so the server's page and the browser's agree.
  let confirmedTime = $derived(
    anchoredAt?.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: timezone,
    }) ?? null,
  );
  // The stamp's date, in the restaurant's zone.
  let redeemedOn = $derived(
    gift.redeemedAt
      ? zonedDateFormat(timezone, { month: 'short', day: 'numeric', year: 'numeric' }).format(
          new Date(gift.redeemedAt),
        )
      : null,
  );

  // The first door is filled in the paper's cream; any door after it is the outline.
  let doors = $derived(
    (
      [
        gift.canOrderOnline ? 'online' : null,
        callPhone ? 'call' : null,
        canRedeemInStore ? 'store' : null,
      ] satisfies (Door | null)[]
    ).filter((door): door is Door => door !== null),
  );
  const variantOf = (door: Door) =>
    doors[0] === door ? ('guest-inverse' as const) : ('guest-inverse-outline' as const);
  let code = $derived(gift.promoCode);

  // How to use it, said once, in the order the doors are drawn. A gift with no code never
  // mentions one.
  let usage = $derived.by(() => {
    switch (doors.join('+')) {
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
    copyFailed = !(await writeCode());
    if (copyFailed) return;
    copied = true;
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => (copied = false), 2000);
  }

  // Held while the staff screen shows, so the phone does not dim or lock at the counter. A
  // hidden page loses the lock, so it is asked again on return.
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
</script>

{#snippet caps(text: string, tone: 'ink' | 'muted' | 'fill')}
  <span
    class={[
      'block text-[11px] leading-none font-bold tracking-[0.14em] uppercase',
      tone === 'muted' && 'text-muted-foreground',
      tone === 'ink' && 'text-primary-ink',
    ]}
  >
    {text}
  </span>
{/snippet}

<!-- The sheet's small ticket prints the code on a stub; a gift without one has no stub. -->
{#snippet codeStub()}
  <p class="flex items-baseline justify-between gap-3">
    {@render caps('Code', 'muted')}
    <span class="font-display text-lg tracking-[0.08em] break-all">{code}</span>
  </p>
{/snippet}

{#snippet confirmCopy()}
  Only do this <span class="font-semibold">in front of a member of staff</span>. It uses this
  one-time gift for good and can’t be undone. You’ll have ten&nbsp;minutes on screen to show them.
{/snippet}

{#snippet confirmButton()}
  <Button {...post('store')} size="guest" class="w-full" pending={redeeming}>
    {#if redeeming}<Spinner />{/if}
    Yes, staff are watching
  </Button>
{/snippet}

<!-- Focusable so choosing a gift can move focus here from the link that is gone. -->
<article id="gift-{gift.id}" tabindex="-1" class="outline-none">
  <!-- Always mounted: a live region created with its content is skipped by some screen readers. -->
  <p role="status" class="sr-only">
    {liveVisible ? 'Gift redeemed. Show this screen to the member of staff serving you.' : ''}
  </p>
  <p role="status" class="sr-only">
    {copied ? 'Code copied' : copyFailed ? `Couldn’t copy. Your code is ${code}.` : ''}
  </p>

  {#if liveVisible}
    <!-- The screen for staff: the instruction, the gift and its code, and a visibly counting
         number, which a screenshot cannot fake. -->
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
            <span class="min-w-0 font-display text-2xl tracking-[0.08em] [overflow-wrap:anywhere]">
              {code}
            </span>
          </p>
        {/if}
      </div>
      {#snippet stub()}
        <div class="flex flex-col items-center gap-3 pt-2 text-center">
          <!-- role="timer" is implicitly aria-live="off". Sized to the phone, up to 8.5rem. -->
          <p role="timer" class="font-display text-[min(8.5rem,28vw)] leading-[0.8] tabular-nums">
            {remaining} <span class="sr-only">left on screen</span>
          </p>
          <p class="text-caption">
            Redeemed at <span class="tabular-nums">{confirmedTime}</span> · on screen for
            ten&nbsp;minutes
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
      <a
        href={chooseHref}
        data-sveltekit-reset={false}
        data-sveltekit-replacestate
        class="ms-auto shrink-0 text-sm font-bold text-primary-ink underline underline-offset-4 outline-none after:absolute after:inset-0 after:rounded-3xl after:content-['']"
      >
        Choose instead<span class="sr-only">: {gift.description}</span>
      </a>
    </div>
  {:else if choice === 'open'}
    <!-- The whole ticket is the Choose link, laid over it; the pill on the stub is its label. -->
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
          <span
            aria-hidden="true"
            class="inline-flex h-11 items-center rounded-xl border-2 border-primary-ink px-5 text-base font-bold text-primary-ink group-hover:bg-primary/10"
          >
            Choose
          </span>
        </div>
      {/snippet}
      {#snippet overlay()}
        <a
          href={chooseHref}
          data-sveltekit-reset={false}
          data-sveltekit-replacestate
          class="absolute inset-0 rounded-3xl"
        >
          <span class="sr-only">Choose: {gift.description}</span>
        </a>
      {/snippet}
    </Ticket>
  {:else}
    <!-- The gift in hand: filled, the screen's lamp. -->
    <Ticket tone="filled">
      <div class="flex flex-col gap-3">
        {#if choice === 'selected'}
          <!-- Change sits by the serial, where the choice was made. -->
          <div class="-my-3 flex items-center justify-between gap-3">
            {#if serial}{@render caps(serial, 'fill')}{/if}
            <a
              href={changeHref}
              data-sveltekit-reset={false}
              data-sveltekit-replacestate
              class="-me-2 inline-flex min-h-11 items-center px-2 text-sm font-bold underline underline-offset-4"
            >
              Change <span class="sr-only">gift</span>
            </a>
          </div>
        {/if}
        <svelte:element
          this={headingTag}
          aria-label={choice === 'selected' ? undefined : headingName}
          class="flex flex-col gap-2"
        >
          {#if choice !== 'selected' && heading}{@render caps(heading, 'fill')}{/if}
          <span class="font-display text-[1.75rem] text-balance">{gift.description}</span>
        </svelte:element>
        <p class="text-small leading-snug text-pretty">{usage}</p>
      </div>
      {#snippet stub()}
        <div class="flex flex-col gap-3">
          {#if code}
            <div class="flex flex-col gap-1.5">
              <!-- Printed whole and selectable; with scripts, a tap copies it too. -->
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
            <!-- Above the doors, where the decision is made. -->
            <p class="text-caption text-pretty">
              Using this gift makes it your pick, and the others go away.
            </p>
          {/if}

          {#if confirming && canRedeemInStore}
            <!-- The confirm step without scripts: the same question, on the ticket itself. -->
            <section
              class="flex flex-col gap-3 rounded-xl bg-primary-foreground p-4 text-primary"
              aria-labelledby="confirm-{gift.id}"
            >
              <h2 id="confirm-{gift.id}" class="font-display text-2xl text-balance">
                Redeem this gift in store?
              </h2>
              <p class="text-small leading-[1.45] text-pretty">{@render confirmCopy()}</p>
              {@render confirmButton()}
              <Button
                href={chooseHref}
                data-sveltekit-reset={false}
                data-sveltekit-replacestate
                size="guest"
                variant="guest-inverse-outline"
                class="w-full"
              >
                Not yet
              </Button>
            </section>
          {:else}
            <div class="flex flex-col gap-2">
              {#if gift.canOrderOnline}
                <!-- Copies the code on the way out, best effort; the post goes ahead regardless. -->
                <Button
                  {...post('online')}
                  size="guest"
                  variant={variantOf('online')}
                  class="w-full"
                  onclick={() => void writeCode()}
                >
                  <ArrowUpRightIcon data-icon="inline-start" />
                  Order online
                </Button>
              {/if}

              {#if callPhone}
                <!-- The page's call form dials from inside the tap. The printed number presses
                     the same button, so a tap on it is stamped too; without scripts it dials on
                     its own. Its ::after makes the small print a 44px tap target. -->
                <Button
                  {...post('call')}
                  bind:ref={callButton}
                  size="guest"
                  variant={variantOf('call')}
                  class="w-full"
                >
                  <PhoneIcon data-icon="inline-start" />
                  Call to order
                </Button>
                <a
                  href="tel:{callPhone}"
                  class="relative self-center text-caption underline underline-offset-4 after:absolute after:-inset-x-3 after:-inset-y-3.5 after:content-['']"
                  onclick={(event) => {
                    event.preventDefault();
                    callButton?.click();
                  }}
                >
                  {formatPhone(callPhone)}
                </a>
              {/if}

              {#if canRedeemInStore}
                <Button
                  href={confirmHref}
                  data-sveltekit-reset={false}
                  data-sveltekit-replacestate
                  size="guest"
                  variant={variantOf('store')}
                  class="w-full"
                  onclick={(event: MouseEvent) => {
                    event.preventDefault();
                    confirmOpen = true;
                  }}
                >
                  <StoreIcon data-icon="inline-start" />
                  Redeem in store
                </Button>
              {/if}
            </div>
          {/if}
        </div>
      {/snippet}
    </Ticket>
  {/if}
</article>

{#if canRedeemInStore && !settled && !liveVisible}
  <AlertDialog.Root bind:open={confirmOpen}>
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
        <AlertDialog.Title class="text-3xl text-balance">
          Redeem this gift in store?
        </AlertDialog.Title>
        <AlertDialog.Description class="leading-[1.45] text-pretty [&_span]:text-foreground">
          {@render confirmCopy()}
        </AlertDialog.Description>
      </AlertDialog.Header>
      {#if refusal}
        <Alert.Root variant="destructive">
          <CircleAlertIcon />
          <Alert.Description>{refusal}</Alert.Description>
        </Alert.Root>
      {/if}
      <!-- Stacked at every width: both are thumb-sized doors. The button posts the page's
           store form by `form=`, from inside this portalled sheet. -->
      <AlertDialog.Footer class="gap-2 pt-0 sm:flex-col-reverse">
        <AlertDialog.Cancel size="guest" variant="guest-outline" class="w-full">
          Not yet
        </AlertDialog.Cancel>
        {@render confirmButton()}
      </AlertDialog.Footer>
    </AlertDialog.Content>
  </AlertDialog.Root>
{/if}
