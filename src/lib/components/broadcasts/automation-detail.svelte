<script lang="ts">
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Textarea } from '$lib/components/ui/textarea';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Card from '$lib/components/ui/card';
  import * as Field from '$lib/components/ui/field';
  import { Switch } from '$lib/components/ui/switch';
  import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import MailIcon from '@lucide/svelte/icons/mail';
  import MessageSquareIcon from '@lucide/svelte/icons/message-square';
  import PauseIcon from '@lucide/svelte/icons/circle-pause';
  import ChannelSwitch from './channel-switch.svelte';
  import OfferResults from './offer-results.svelte';
  import OfferSet from './offer-set.svelte';
  import EmailPreview from '$lib/components/messages/email-preview.svelte';
  import SmsPreview from '$lib/components/messages/sms-preview.svelte';
  import StatTile from '$lib/components/dashboard/stat-tile.svelte';
  import TrendCard from '$lib/components/dashboard/trend-card.svelte';
  import { bucketSum, buildBuckets, rangeFor } from '$lib/dashboard/series';
  import { sendsEmail, sendsSms } from '$lib/sms';
  import type { AutomationCopy } from '$lib/server/automation-routes';
  import type { AutomationPreview } from '$lib/server/automation-preview';
  import type { AutomationStats, OfferStat } from '$lib/server/campaign-stats';
  import type { AutomationTemplate } from '$lib/server/offers';

  // One automation's own page. Every preview is rendered by the same template
  // function the real send calls.

  interface Props {
    backHref: string;
    backLabel: string;
    copy: AutomationCopy;
    /** The offers this automation sends, active and in the set's own order. */
    offers: AutomationTemplate[];
    /** Retired ones, kept so the owner can send one again. */
    retired: AutomationTemplate[];
    /** The same figures as the tiles, per offer; drawn once the set is plural. */
    offerStats: OfferStat[];
    maxOffers: number;
    canAddOffer: boolean;
    /** Whether this automation may send more than one offer at all. */
    plural: boolean;
    status: string;
    paused: boolean;
    /** `campaign.channels` verbatim: 'email' | 'sms' | 'both'. */
    channels: string;
    reminderChannels: string;
    reviewChannels: string;
    preview: AutomationPreview | null;
    stats: AutomationStats;
    /** The restaurant's redemption mode, as the column's string. */
    redemption: string;
    /** Who the automation's own text reaches; see `ownMessageAudience`. */
    smsAudience: string;
    /** Each stage has its own audience sentence: the follow-ups reach guests already on the list. */
    reminderAudience: string | null;
    reviewAudience: string | null;
    /** Today in the restaurant's zone, as the chart's days are keyed. */
    today: string;
    form: Record<string, unknown> | null;
  }

  let {
    backHref,
    backLabel,
    copy,
    offers,
    retired,
    offerStats,
    maxOffers,
    canAddOffer,
    plural,
    status,
    paused,
    channels,
    reminderChannels,
    reviewChannels,
    preview,
    stats,
    redemption,
    smsAudience,
    reminderAudience,
    reviewAudience,
    today,
    form
  }: Props = $props();

  const num = new Intl.NumberFormat('en-US');
  const pct = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 0 });

  let emails = $derived(sendsEmail(channels));
  let texts = $derived(sendsSms(channels));
  let reminderTexts = $derived(sendsSms(reminderChannels));
  let reviewTexts = $derived(sendsSms(reviewChannels));

  // The per-offer table appears once a second offer has ever existed, retired included.
  let hasSet = $derived(offers.length + retired.length > 1);

  let active = $derived(status === 'active');
  let message = $derived(form && 'message' in form ? (form.message as string) : null);
  let offOpen = $state(false);

  const range = rangeFor('30d');
  let buckets = $derived(bucketSum(stats.clicks, buildBuckets(today, range)));
  let clickSpark = $derived(buckets.map((b) => b.value));
  let redemptionBuckets = $derived(bucketSum(stats.redemptions, buildBuckets(today, range)));
  let redemptionSpark = $derived(redemptionBuckets.map((b) => b.value));

  // One tile per door the restaurant has.
  let showClicks = $derived(redemption !== 'in-store');
  let showRedemptions = $derived(redemption === 'in-store' || redemption === 'both');
  let tileCount = $derived(2 + (showClicks ? 1 : 0) + (showRedemptions ? 1 : 0));
  let usesGift = $derived(showRedemptions ? 'uses their gift' : 'uses their ordering link');

  // The count `stats.rate` is over, the same choice `automationTotals` makes.
  let rated = $derived(
    showClicks && showRedemptions ? stats.used : showRedemptions ? stats.redeemed : stats.clicked
  );

  // Posts a form and toasts. `closes` dismisses the dialog itself: an
  // `AlertDialog.Action` given `type="submit"` no longer closes on click.
  function announce(success: string, closes = false) {
    return () => {
      if (closes) offOpen = false;
      return async ({
        result,
        update
      }: {
        result: { type: string };
        update: (opts?: { reset?: boolean }) => Promise<void>;
      }) => {
        await update({ reset: false });
        if (result.type === 'success') toast.success(success);
      };
    };
  }
</script>

<div class="flex flex-col gap-8">
  <a
    href={backHref}
    class="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
  >
    <ArrowLeftIcon class="size-4" />
    {backLabel}
  </a>

  {#if message}
    <Alert.Root variant="destructive">
      <CircleAlertIcon />
      <Alert.Description>{message}</Alert.Description>
    </Alert.Root>
  {/if}

  <!-- `canEmail`/`canSms` refuse while paused, so "Active" alone would mislead. -->
  {#if paused}
    <Alert.Root>
      <PauseIcon />
      <Alert.Title>This restaurant is paused</Alert.Title>
      <Alert.Description>
        Nothing below is being sent: not this automation, not any other. Signups still work and
        guests are still recorded; the messages resume when the pause is lifted.
      </Alert.Description>
    </Alert.Root>
  {/if}

  <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
    <div>
      <!-- `h2`: the dashboard layout's header band is the page's `h1`. -->
      <h2 class="font-display text-2xl font-semibold tracking-tight sm:text-3xl">{copy.title}</h2>
      <p class="mt-1.5 max-w-prose text-sm leading-relaxed text-muted-foreground">
        {copy.subtitle}
        {#if !active && copy.canSwitchOff}
          <span class="text-foreground">Nothing is sent until you turn it on.</span>
        {/if}
      </p>
    </div>
    <div class="flex items-center gap-2">
      <span
        class="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium {paused
          ? 'bg-destructive/10 text-destructive'
          : active
            ? 'bg-primary/20 text-primary-ink'
            : 'bg-muted text-muted-foreground'}"
      >
        {#if active && !paused}
          <span class="size-1.5 rounded-full bg-primary-ink"></span>
        {/if}
        {paused ? 'Paused' : active ? 'Active' : 'Off'}
      </span>
      {#if copy.canSwitchOff}
        {#if active}
          <!-- Only switching off is confirmed: it silently stops guests receiving something. -->
          <AlertDialog.Root bind:open={offOpen}>
            <AlertDialog.Trigger>
              {#snippet child({ props })}
                <Button {...props} variant="outline" size="sm" class="rounded-full">Turn off</Button
                >
              {/snippet}
            </AlertDialog.Trigger>
            <AlertDialog.Content>
              <AlertDialog.Header>
                <AlertDialog.Title>Turn off the {copy.title.toLowerCase()}?</AlertDialog.Title>
                <AlertDialog.Description>
                  Guests who qualify from now on get nothing, and nobody is told. Offers already
                  sent keep working. You can turn it back on whenever you like.
                </AlertDialog.Description>
              </AlertDialog.Header>
              <AlertDialog.Footer>
                <AlertDialog.Cancel>Keep it on</AlertDialog.Cancel>
                <form
                  method="post"
                  action="?/toggle"
                  use:enhance={announce(`${copy.title} turned off.`, true)}
                >
                  <AlertDialog.Action type="submit">Turn it off</AlertDialog.Action>
                </form>
              </AlertDialog.Footer>
            </AlertDialog.Content>
          </AlertDialog.Root>
        {:else}
          <form method="post" action="?/toggle" use:enhance={announce(`${copy.title} is on.`)}>
            <Button type="submit" size="sm" class="rounded-full">Turn on</Button>
          </form>
        {/if}
      {/if}
    </div>
  </div>

  <!-- What an owner changes comes first, then how it is doing, then the previews. -->
  <OfferSet
    {offers}
    {retired}
    canAdd={canAddOffer}
    {maxOffers}
    {plural}
    showLink={showClicks}
    {showRedemptions}
    placeholder={copy.placeholder}
    label={copy.title}
  />

  <Card.Root>
    <Card.Header>
      <Card.Title class="text-base font-semibold">How it's sent</Card.Title>
      <Card.Description>{smsAudience} Texts cost money to send.</Card.Description>
    </Card.Header>
    <Card.Content class="flex flex-col gap-2.5">
      <!-- Read from `channels`: a campaign on 'sms' sends no email. -->
      <div class="flex items-center justify-between gap-4 rounded-xl border px-3.5 py-3">
        <div class="min-w-0">
          <p class="text-sm font-medium" id="email-channel-label">Email</p>
          <p class="text-xs leading-relaxed text-muted-foreground">
            {#if emails}
              {copy.emailAudience} Always on for this message.
            {:else}
              This campaign is set to send by text only, so no email goes out.
            {/if}
          </p>
        </div>
        <Switch checked={emails} disabled aria-labelledby="email-channel-label" />
      </div>

      <ChannelSwitch
        action="?/toggleText"
        on={texts}
        label="{copy.title} by text"
        hint="Sent alongside the email, to guests who agreed to texts."
        audience={smsAudience}
      />

      <!-- Each follow-up stage has its own switch and its own audience sentence. -->
      {#if copy.hasReminder}
        <ChannelSwitch
          action="?/toggleReminderText"
          on={reminderTexts}
          label="Reminder texts"
          hint="A follow-up a few days later if the offer goes unused, by text as well as email."
          audience={reminderAudience ?? smsAudience}
        />
      {/if}

      {#if copy.hasReview}
        <ChannelSwitch
          action="?/toggleReviewText"
          on={reviewTexts}
          label="Review request texts"
          hint="Follows a day or two after a guest {usesGift}, by text as well as email."
          audience={reviewAudience ?? smsAudience}
        />
      {/if}
    </Card.Content>
  </Card.Root>

  <div>
    <h3 class="font-display text-xl font-semibold tracking-tight">How it's doing</h3>
    <p class="mt-1 max-w-prose text-sm leading-relaxed text-muted-foreground">
      The numbers are all-time, for this campaign only. The shape under each and the chart below
      them are the last 30 days.
    </p>
  </div>

  <div
    class={[
      '-mt-1 grid gap-4',
      tileCount === 4 ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'
    ]}
  >
    <StatTile label="Offers sent" value={num.format(stats.issued)} color="var(--chart-2)" />
    {#if showClicks}
      <StatTile
        label="Link clicks"
        value={num.format(stats.clicked)}
        sub="Counted once per offer, however often a guest comes back to it"
        spark={clickSpark}
        color="var(--chart-1)"
      />
    {/if}
    {#if showRedemptions}
      <StatTile
        label="In-store redemptions"
        value={num.format(stats.redeemed)}
        sub="Guests who showed their gift to staff"
        spark={redemptionSpark}
        color="var(--chart-5)"
      />
    {/if}
    <StatTile
      label={showClicks && showRedemptions
        ? 'Use rate'
        : showRedemptions
          ? 'Redemption rate'
          : 'Click rate'}
      value={stats.rate === null ? '—' : pct.format(stats.rate)}
      sub={stats.issued === 0
        ? 'Nothing sent yet'
        : `${num.format(rated)} of ${num.format(stats.issued)} offers`}
      meter={stats.rate}
      color="var(--chart-4)"
    />
  </div>

  {#if hasSet}
    <OfferResults offers={offerStats} {showClicks} {showRedemptions} />
  {/if}

  <div class={['grid gap-4', showClicks && showRedemptions ? 'lg:grid-cols-2' : '']}>
    {#if showClicks}
      <TrendCard
        title="Link clicks"
        description="The last 30 days."
        form="bar"
        {buckets}
        grain={range.grain}
        color="var(--chart-1)"
        seriesLabel="Clicks"
        format={(v) => num.format(v)}
        empty={stats.clicked === 0}
        emptyTitle="No link clicks yet"
        emptyDescription="They appear here as guests use the online door of their gift."
      />
    {/if}
    {#if showRedemptions}
      <TrendCard
        title="In-store redemptions"
        description="The last 30 days."
        form="bar"
        buckets={redemptionBuckets}
        grain={range.grain}
        color="var(--chart-5)"
        seriesLabel="Redemptions"
        format={(v) => num.format(v)}
        empty={stats.redeemed === 0}
        emptyTitle="No in-store redemptions yet"
        emptyDescription="They appear here as guests tap “Redeem in store” in front of your staff."
      />
    {/if}
  </div>

  <section class="flex flex-col gap-5">
    <div>
      <h3 class="font-display text-xl font-semibold tracking-tight">What the guest gets</h3>
      <p class="mt-1 max-w-prose text-sm leading-relaxed text-muted-foreground">
        Rendered by the same templates that send the real thing. The name, code and link are
        stand-ins; everything else is exactly what goes out.
      </p>
    </div>

    <ol class="flex flex-col">
      {#each preview?.stages ?? [] as stage, i (stage.label)}
        {@const last = i === (preview?.stages.length ?? 0) - 1}
        <li class="relative flex gap-4 pb-8 last:pb-0 sm:gap-6">
          <!-- `aria-hidden`: the ordinal is already carried by the <ol>. -->
          <div class="flex shrink-0 flex-col items-center" aria-hidden="true">
            <span
              class="flex size-9 items-center justify-center rounded-full bg-primary/15 font-display text-sm font-semibold text-primary-ink ring-4 ring-background"
            >
              {i + 1}
            </span>
            {#if !last}
              <span class="mt-1 w-px flex-1 border-l border-dashed border-border"></span>
            {/if}
          </div>

          <details class="group/stage min-w-0 flex-1">
            <summary
              class="flex cursor-pointer list-none flex-wrap items-baseline gap-x-3 gap-y-1 rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&::-webkit-details-marker]:hidden"
            >
              <h4 class="text-base font-semibold">{stage.label}</h4>
              <p class="text-xs text-muted-foreground">{stage.when}</p>
              <span
                class="text-xs font-medium text-primary-ink underline-offset-4 group-hover/stage:underline"
              >
                <span class="group-open/stage:hidden">Preview</span>
                <span class="hidden group-open/stage:inline">Hide preview</span>
              </span>
            </summary>

            {#if stage.blocked}
              <!-- Rendered but never sent; say so rather than hide the stage. -->
              <p
                class="mt-3 rounded-lg border border-dashed px-3 py-2 text-xs leading-relaxed text-muted-foreground"
              >
                {stage.blocked}
              </p>
            {/if}

            <div class="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
              <div class="flex min-w-0 flex-col gap-2">
                <p class="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <MailIcon class="size-3.5 shrink-0" />
                  <span class="truncate">{stage.email.subject}</span>
                </p>
                <EmailPreview subject={stage.email.subject} html={stage.email.html} class="h-110" />
              </div>
              <div class="flex flex-col gap-2">
                <p class="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <MessageSquareIcon class="size-3.5 shrink-0" />
                  Text message
                </p>
                {#if stage.sms}
                  <SmsPreview
                    restaurantName={preview!.restaurantName}
                    body={stage.sms.body}
                    segments={stage.sms.segments}
                  />
                {:else}
                  <p
                    class="rounded-lg border border-dashed p-4 text-xs leading-relaxed text-muted-foreground"
                  >
                    Texts are off for this message, so only the email goes out. Switch them on below
                    to see what the text would say.
                  </p>
                {/if}
              </div>
            </div>
          </details>
        </li>
      {/each}
    </ol>
  </section>
</div>
