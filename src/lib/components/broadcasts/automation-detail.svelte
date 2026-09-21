<script lang="ts">
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import { Button } from '$lib/components/ui/button';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Field from '$lib/components/ui/field';
  import { Input } from '$lib/components/ui/input';
  import { Switch } from '$lib/components/ui/switch';
  import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import MailIcon from '@lucide/svelte/icons/mail';
  import MessageSquareIcon from '@lucide/svelte/icons/message-square';
  import PauseIcon from '@lucide/svelte/icons/circle-pause';
  import ChannelSwitch from './channel-switch.svelte';
  import OfferResults from './offer-results.svelte';
  import OfferSet from './offer-set.svelte';
  import {
    CARD,
    CARD_TITLE,
    CHARCOAL_BTN,
    CHIP,
    DIALOG_FOOT,
    DIALOG_HEAD,
    HINT,
    INPUT,
    LABEL,
    OUTLINE_BTN,
    ROW,
    SECTION_TEXT,
    SWITCH_FIXED
  } from './lamp';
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
  import type { ReferralStats } from '$lib/server/referrals';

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
    /** The referral programme's own limit and funnel; absent on every other automation. */
    referral?: { cap: number; capMax: number; stats: ReferralStats } | null;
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
    referral = null,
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
  let capMessage = $derived(form && 'capMessage' in form ? (form.capMessage as string) : null);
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

<div class="flex flex-col gap-5">
  <a
    href={backHref}
    class="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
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

  <div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
    <div>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
        <!-- `h2`: the dashboard layout's header band is the page's `h1`. -->
        <h2 class="font-display text-3xl sm:text-4xl">{copy.title}</h2>
        <span
          class="{CHIP} {paused
            ? 'bg-destructive/10 text-destructive'
            : active
              ? 'bg-foreground text-background'
              : 'bg-background text-muted-foreground'}"
        >
          {#if active && !paused}
            <span class="size-[7px] rounded-full bg-primary"></span>
          {/if}
          {paused ? 'Paused' : active ? 'Active' : 'Off'}
        </span>
      </div>
      <p class="mt-2 {SECTION_TEXT}">
        {copy.subtitle}
        {#if !active && copy.canSwitchOff}
          <span class="text-foreground">Nothing is sent until you turn it on.</span>
        {/if}
      </p>
    </div>

    {#if copy.canSwitchOff}
      {#if active}
        <!-- Only switching off is confirmed: it silently stops guests receiving something. -->
        <AlertDialog.Root bind:open={offOpen}>
          <AlertDialog.Trigger>
            {#snippet child({ props })}
              <Button {...props} variant="outline" size="cta-sm" class={OUTLINE_BTN}>
                Turn off
              </Button>
            {/snippet}
          </AlertDialog.Trigger>
          <AlertDialog.Content class="gap-3.5 rounded-3xl p-6 sm:max-w-lg">
            <AlertDialog.Header class={DIALOG_HEAD}>
              <AlertDialog.Title class="font-display text-2xl">
                Turn off the {copy.title.toLowerCase()}?
              </AlertDialog.Title>
              <AlertDialog.Description class="text-[15px] leading-relaxed">
                Guests who qualify from now on get nothing, and nobody is told. Offers already sent
                keep working. You can turn it back on whenever you like.
              </AlertDialog.Description>
            </AlertDialog.Header>
            <AlertDialog.Footer class={DIALOG_FOOT}>
              <AlertDialog.Cancel size="cta-sm" class={OUTLINE_BTN}>Keep it on</AlertDialog.Cancel>
              <form
                method="post"
                action="?/toggle"
                use:enhance={announce(`${copy.title} turned off.`, true)}
              >
                <AlertDialog.Action
                  type="submit"
                  variant="ghost"
                  size="cta-sm"
                  class={CHARCOAL_BTN}
                >
                  Turn it off
                </AlertDialog.Action>
              </form>
            </AlertDialog.Footer>
          </AlertDialog.Content>
        </AlertDialog.Root>
      {:else}
        <form method="post" action="?/toggle" use:enhance={announce(`${copy.title} is on.`)}>
          <Button type="submit" variant="ghost" size="cta-sm" class={CHARCOAL_BTN}>Turn on</Button>
        </form>
      {/if}
    {/if}
  </div>

  <!-- What an owner changes comes first, then how it is doing, then the previews. -->
  <div class="grid gap-4 lg:grid-cols-[1.5fr_1fr] lg:items-start">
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

    <div class="flex flex-col gap-4">
      <section class="flex flex-col gap-4 {CARD}">
        <div>
          <h3 class={CARD_TITLE}>How it's sent</h3>
          <p class="mt-1 {HINT}">{smsAudience} Texts cost money to send.</p>
        </div>

        <div class="flex flex-col">
          <!-- Read from `channels`: a campaign on 'sms' sends no email. -->
          <div class="flex items-center gap-4 {ROW}">
            <div class="min-w-0 flex-1">
              <p class="text-[15px] font-bold" id="email-channel-label">Email</p>
              <p class="mt-0.5 {HINT}">
                {#if emails}
                  {copy.emailAudience} Always on for this message.
                {:else}
                  This campaign is set to send by text only, so no email goes out.
                {/if}
              </p>
            </div>
            <!-- On and not switchable, so it is not the lamp. -->
            <Switch
              checked={emails}
              disabled
              aria-labelledby="email-channel-label"
              class={SWITCH_FIXED}
            />
          </div>

          <ChannelSwitch
            action="?/toggleText"
            on={texts}
            label="{copy.title} by text"
            hint={referral
              ? 'The invite and each reward, alongside the email, to guests who agreed to texts.'
              : 'Sent alongside the email, to guests who agreed to texts.'}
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
        </div>
      </section>

      {#if referral}
        <section class="flex flex-col gap-4 {CARD}">
          <div>
            <h3 class={CARD_TITLE}>Reward limit</h3>
            <p class="mt-1 {HINT}">
              One reward for each friend who joins and uses their welcome gift, up to this many for
              any one guest.
            </p>
          </div>
          <form
            method="post"
            action="?/saveCap"
            class="flex flex-wrap items-end gap-3"
            use:enhance={announce('Reward limit saved.')}
          >
            <Field.Field class="w-32" data-invalid={capMessage ? true : undefined}>
              <Field.FieldLabel for="reward-cap" class={LABEL}>Rewards per guest</Field.FieldLabel>
              <Input
                id="reward-cap"
                name="cap"
                type="number"
                inputmode="numeric"
                min="1"
                max={referral.capMax}
                step="1"
                required
                value={referral.cap}
                aria-invalid={capMessage ? true : undefined}
                aria-describedby={capMessage ? 'reward-cap-error' : undefined}
                class={INPUT}
              />
            </Field.Field>
            <Button type="submit" variant="ghost" size="cta-sm" class={CHARCOAL_BTN}>Save</Button>
          </form>
          {#if capMessage}
            <p id="reward-cap-error" class="text-[13px] text-destructive">{capMessage}</p>
          {/if}
        </section>
      {/if}
    </div>
  </div>

  <div>
    <h3 class={CARD_TITLE}>How it's doing</h3>
    <p class="mt-1 max-w-[62ch] {HINT}">
      The numbers are all-time, for this campaign only. The shape under each and the chart below
      them are the last 30 days.
    </p>
  </div>

  {#if referral}
    <!-- The funnel above the reward's own figures. No sparks: these are all-time counts. -->
    <div class="grid gap-4 sm:grid-cols-3">
      <StatTile
        label="Guests invited"
        value={num.format(referral.stats.invited)}
        sub="Sent their personal link"
        color="var(--chart-4)"
      />
      <StatTile
        label="Friends joined"
        value={num.format(referral.stats.joined)}
        sub="New guests who came through a link"
        color="var(--chart-2)"
      />
      <StatTile
        label="Friends who used their gift"
        value={num.format(referral.stats.qualified)}
        sub="Each one earns the guest who invited them a reward, up to the limit"
        color="var(--chart-5)"
      />
    </div>
  {/if}

  <div class={['grid gap-4', tileCount === 4 ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3']}>
    <StatTile
      label={referral ? 'Rewards sent' : 'Offers sent'}
      value={num.format(stats.issued)}
      color="var(--chart-4)"
    />
    {#if showClicks}
      <StatTile
        label="Link clicks"
        value={num.format(stats.clicked)}
        sub="Counted once per offer, however often a guest comes back to it"
        spark={clickSpark}
        color="var(--chart-2)"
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
    <!-- chart-3 here, and no tile on this page takes chart-1: in the dark ramp
         chart-1 is the lamp itself, and the lamp belongs to the switches. -->
    <StatTile
      label={showClicks && showRedemptions
        ? 'Use rate'
        : showRedemptions
          ? 'Redemption rate'
          : 'Click rate'}
      value={stats.rate === null ? '' : pct.format(stats.rate)}
      empty={stats.rate === null ? 'No rate yet' : undefined}
      sub={stats.issued === 0
        ? 'Nothing sent yet'
        : `${num.format(rated)} of ${num.format(stats.issued)} offers`}
      meter={stats.rate}
      color="var(--chart-3)"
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
        color="var(--chart-2)"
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

  <section class="flex flex-col gap-4 {CARD}">
    <div>
      <h3 class={CARD_TITLE}>What the guest gets</h3>
      <p class="mt-1 max-w-[62ch] {HINT}">
        Rendered by the same templates that send the real thing. The name, code and link are
        stand-ins; everything else is exactly what goes out.
      </p>
    </div>

    <ol class="flex flex-col">
      {#each preview?.stages ?? [] as stage, i (stage.label)}
        <li class="flex gap-3.5 {ROW}">
          <!-- `aria-hidden`: the ordinal is already carried by the <ol>. -->
          <span
            class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-background font-display text-base"
            aria-hidden="true"
          >
            {i + 1}
          </span>

          <details class="group/stage min-w-0 flex-1">
            <summary
              class="flex cursor-pointer list-none flex-col gap-1 rounded-md focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none [&::-webkit-details-marker]:hidden"
            >
              <span class="text-[15px] font-bold">{stage.label}</span>
              <span class={HINT}>{stage.when}</span>
              <span
                class="text-[13px] font-medium text-primary-ink underline-offset-4 group-hover/stage:underline"
              >
                <span class="group-open/stage:hidden">Preview</span>
                <span class="hidden group-open/stage:inline">Hide preview</span>
              </span>
            </summary>

            {#if stage.blocked}
              <!-- Rendered but never sent; say so rather than hide the stage. -->
              <p class="mt-3 rounded-xl border-2 border-dashed border-border px-3.5 py-2.5 {HINT}">
                {stage.blocked}
              </p>
            {/if}

            <div class="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
              <div class="flex min-w-0 flex-col gap-2">
                <p class="flex items-center gap-1.5 {HINT}">
                  <MailIcon class="size-3.5 shrink-0" />
                  <span class="truncate">{stage.email.subject}</span>
                </p>
                <EmailPreview
                  subject={stage.email.subject}
                  html={stage.email.html}
                  class="h-110 rounded-xl"
                />
              </div>
              <div class="flex flex-col gap-2">
                <p class="flex items-center gap-1.5 {HINT}">
                  <MessageSquareIcon class="size-3.5 shrink-0" />
                  By text
                </p>
                {#if stage.sms}
                  <SmsPreview
                    restaurantName={preview!.restaurantName}
                    body={stage.sms.body}
                    segments={stage.sms.segments}
                  />
                {:else}
                  <p class="rounded-xl border-2 border-dashed border-border p-4 {HINT}">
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
