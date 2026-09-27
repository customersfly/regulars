<script lang="ts">
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import { formatCount, formatPercent } from '$lib/format';
  import { USE_WORDING, redeemsInStore, redeemsOnline } from '$lib/redemption';
  import { sendsEmail, sendsSms } from '$lib/sms';
  import { bucketSum, buildBuckets, rangeFor } from '$lib/dashboard/series';
  import Seo from '$lib/components/seo.svelte';
  import StatTile from '$lib/components/dashboard/stat-tile.svelte';
  import TrendCard from '$lib/components/dashboard/trend-card.svelte';
  import ChannelSwitch from '$lib/components/broadcasts/channel-switch.svelte';
  import MessageStages from '$lib/components/broadcasts/message-stages.svelte';
  import OfferResults from '$lib/components/broadcasts/offer-results.svelte';
  import OfferSet from '$lib/components/broadcasts/offer-set.svelte';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Card from '$lib/components/ui/card';
  import * as Field from '$lib/components/ui/field';
  import { Switch } from '$lib/components/ui/switch';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import PauseIcon from '@lucide/svelte/icons/circle-pause';
  import type { SubmitFunction } from '@sveltejs/kit';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  /** How each automation introduces itself, in the guest's terms. */
  const COPY = {
    welcome: {
      title: 'Welcome offer',
      subtitle: 'Sent the moment a guest joins your VIP list.',
      placeholder: 'A free tiramisù on your next visit',
      emailAudience: 'Every guest who joins your VIP list is emailed this.'
    },
    birthday: {
      title: 'Birthday offer',
      subtitle: "Sent on a guest's birthday, in the morning.",
      placeholder: 'A free dessert to celebrate your birthday',
      emailAudience: 'Emailed to guests who gave you their birthday, on the day itself.'
    },
    referral: {
      title: 'Refer a friend',
      subtitle:
        'Guests who joined at your restaurant are invited to share a personal link about an hour after using their welcome gift. When a friend they invite uses theirs, the guest gets this reward.',
      placeholder: '$5 off $15',
      emailAudience:
        'The invite is emailed to guests who joined at your restaurant, and the reward to guests whose friend came in.'
    }
  };

  let copy = $derived(COPY[data.type]);
  let message = $derived(form && 'message' in form ? form.message : null);
  let capMessage = $derived(form && 'capMessage' in form ? form.capMessage : null);
  let paused = $derived(data.restaurant.paused);

  let showClicks = $derived(redeemsOnline(data.redemption));
  let showRedemptions = $derived(redeemsInStore(data.redemption));
  let wording = $derived(USE_WORDING[data.redemption]);

  // The last 30 days in the restaurant's own days, for the sparklines and the charts.
  const range = rangeFor('30d');
  let days = $derived(buildBuckets(data.today, range));
  let clickBuckets = $derived(bucketSum(data.stats.clicks, days));
  let clickSpark = $derived(clickBuckets.map((b) => b.value));
  let redemptionBuckets = $derived(bucketSum(data.stats.redemptions, days));
  let redemptionSpark = $derived(redemptionBuckets.map((b) => b.value));

  let emails = $derived(sendsEmail(data.channels));

  // The per-offer table once a second offer has ever existed, retired included.
  let hasSet = $derived(data.offers.length + data.retired.length > 1);

  let offOpen = $state(false);
  let toggling = $state(false);
  let savingCap = $state(false);

  /** Posts a form, marks it pending and toasts on success. */
  function announce(success: string, pending: (on: boolean) => void): SubmitFunction {
    return () => {
      pending(true);
      return async ({ result, update }) => {
        await update({ reset: false });
        pending(false);
        if (result.type !== 'success') return;
        offOpen = false;
        toast.success(success);
      };
    };
  }
</script>

<Seo title={copy.title} description="An always-on campaign." noindex />

<div class="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 pt-7 pb-14 sm:px-6 sm:pb-20">
  {#if message}
    <Alert.Root variant="destructive">
      <CircleAlertIcon />
      <Alert.Description>{message}</Alert.Description>
    </Alert.Root>
  {/if}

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
        <!-- `h2`: the layout's band is the page's `h1`. -->
        <h2 class="font-display text-3xl sm:text-4xl">{copy.title}</h2>
        <!-- Paused outranks active: nothing is sent while the restaurant is paused. -->
        <Badge
          variant={paused ? 'alert' : data.active ? 'ink' : 'off'}
          lit={!paused && data.active}
        >
          {paused ? 'Paused' : data.active ? 'Active' : 'Off'}
        </Badge>
      </div>
      <p class="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-muted-foreground">
        {copy.subtitle}
        {#if !data.active}
          <span class="text-foreground">Nothing is sent until you turn it on.</span>
        {/if}
      </p>
    </div>

    {#if data.canSwitchOff}
      {#if data.active}
        <!-- Only switching off is confirmed: it silently stops guests receiving something. -->
        <AlertDialog.Root bind:open={offOpen}>
          <AlertDialog.Trigger>
            {#snippet child({ props })}
              <Button {...props} variant="cta-outline" size="cta-sm">Turn off</Button>
            {/snippet}
          </AlertDialog.Trigger>
          <AlertDialog.Content>
            <AlertDialog.Header>
              <AlertDialog.Title>Turn off the {copy.title.toLowerCase()}?</AlertDialog.Title>
              <AlertDialog.Description>
                Guests who qualify from now on get nothing, and nobody is told. Offers already sent
                keep working. You can turn it back on whenever you like.
              </AlertDialog.Description>
            </AlertDialog.Header>
            <AlertDialog.Footer>
              <AlertDialog.Cancel variant="cta-outline" size="cta-sm">Keep it on</AlertDialog.Cancel
              >
              <form
                method="post"
                action="?/toggle"
                use:enhance={announce(`${copy.title} turned off.`, (on) => (toggling = on))}
              >
                <AlertDialog.Action
                  type="submit"
                  variant="cta-charcoal"
                  size="cta-sm"
                  disabled={toggling}
                >
                  {#if toggling}<Spinner data-icon="inline-start" />{/if}
                  Turn it off
                </AlertDialog.Action>
              </form>
            </AlertDialog.Footer>
          </AlertDialog.Content>
        </AlertDialog.Root>
      {:else}
        <form
          method="post"
          action="?/toggle"
          use:enhance={announce(`${copy.title} is on.`, (on) => (toggling = on))}
        >
          <Button type="submit" variant="cta-charcoal" size="cta-sm" disabled={toggling}>
            {#if toggling}<Spinner data-icon="inline-start" />{/if}
            Turn on
          </Button>
        </form>
      {/if}
    {/if}
  </div>

  <!-- What an owner changes comes first, then how it is doing, then the messages. -->
  <div class="grid gap-4 lg:grid-cols-[1.5fr_1fr] lg:items-start">
    <OfferSet
      offers={data.offers}
      retired={data.retired}
      canAdd={data.canAddOffer}
      maxOffers={data.maxOffers}
      redemption={data.redemption}
      placeholder={copy.placeholder}
      label={copy.title}
    />

    <div class="flex flex-col gap-4">
      <Card.Root class="gap-4 [--card-spacing:--spacing(6)]">
        <Card.Header>
          <Card.Title class="text-xl font-bold tracking-tight">How it's sent</Card.Title>
          <Card.Description class="text-[13px] leading-snug">
            {data.audience.own} Texts cost money to send.
          </Card.Description>
        </Card.Header>
        <!-- Each message has its own switch and its own audience sentence. -->
        <Card.Content class="flex flex-col divide-y divide-muted">
          <!-- Read from `channels`: a campaign on 'sms' sends no email. -->
          <div class="flex items-center gap-4 py-3.5">
            <div class="min-w-0 flex-1">
              <p class="text-[15px] font-bold" id="email-channel-label">Email</p>
              <p class="mt-0.5 text-[13px] leading-snug text-muted-foreground">
                {#if emails}
                  {copy.emailAudience} Always on for this message.
                {:else}
                  This campaign is set to send by text only, so no email goes out.
                {/if}
              </p>
            </div>
            <!-- On and not switchable, so it is not the lamp: it stays grey. -->
            <Switch
              checked={emails}
              disabled
              size="lg"
              aria-labelledby="email-channel-label"
              class="data-checked:bg-border"
            />
          </div>
          <ChannelSwitch
            action="?/toggleText"
            on={sendsSms(data.channels)}
            label="{copy.title} by text"
            hint={data.referral
              ? 'The invite and each reward, alongside the email, to guests who agreed to texts.'
              : 'Sent alongside the email, to guests who agreed to texts.'}
            audience={data.audience.own}
          />
          {#if data.reminderChannels !== null && data.audience.reminder !== null}
            <ChannelSwitch
              action="?/toggleReminderText"
              on={sendsSms(data.reminderChannels)}
              label="Reminder texts"
              hint="A follow-up a few days later if the offer goes unused, by text as well as email."
              audience={data.audience.reminder}
            />
          {/if}
          {#if data.reviewChannels !== null && data.audience.review !== null}
            <ChannelSwitch
              action="?/toggleReviewText"
              on={sendsSms(data.reviewChannels)}
              label="Review request texts"
              hint="Follows a day or two after a guest {wording.engagement}, by text as well as email."
              audience={data.audience.review}
            />
          {/if}
        </Card.Content>
      </Card.Root>

      {#if data.referral}
        <Card.Root class="gap-4 [--card-spacing:--spacing(6)]">
          <Card.Header>
            <Card.Title class="text-xl font-bold tracking-tight">Reward limit</Card.Title>
            <Card.Description class="text-[13px] leading-snug">
              One reward for each friend who joins and uses their welcome gift, up to this many for
              any one guest.
            </Card.Description>
          </Card.Header>
          <Card.Content>
            <form
              method="post"
              action="?/saveCap"
              class="flex flex-wrap items-end gap-3"
              use:enhance={announce('Reward limit saved.', (on) => (savingCap = on))}
            >
              <Field.Field class="w-36" data-invalid={capMessage ? true : undefined}>
                <Field.FieldLabel for="reward-cap">Rewards per guest</Field.FieldLabel>
                <Input
                  id="reward-cap"
                  name="cap"
                  type="number"
                  inputmode="numeric"
                  min="1"
                  max={data.referral.capMax}
                  step="1"
                  required
                  value={data.referral.cap}
                  aria-invalid={capMessage ? true : undefined}
                  aria-describedby={capMessage ? 'reward-cap-error' : undefined}
                />
              </Field.Field>
              <Button type="submit" variant="cta-charcoal" size="cta-sm" disabled={savingCap}>
                {#if savingCap}<Spinner data-icon="inline-start" />{/if}
                Save
              </Button>
            </form>
            {#if capMessage}
              <p id="reward-cap-error" class="mt-2 text-[13px] text-destructive">{capMessage}</p>
            {/if}
          </Card.Content>
        </Card.Root>
      {/if}
    </div>
  </div>

  <div>
    <h3 class="text-xl font-bold tracking-tight">How it's doing</h3>
    <p class="mt-1 max-w-[62ch] text-[13px] leading-snug text-muted-foreground">
      The numbers are all-time, for this campaign only. The shape under each and the chart below
      them are the last 30 days.
    </p>
  </div>

  {#if data.referral}
    <!-- The funnel above the reward's own figures. No sparks: these are all-time counts. -->
    <div class="grid gap-4 sm:grid-cols-3">
      <StatTile
        label="Guests invited"
        value={formatCount(data.referral.stats.invited)}
        sub="Sent their personal link"
        color="var(--chart-4)"
      />
      <StatTile
        label="Friends joined"
        value={formatCount(data.referral.stats.joined)}
        sub="New guests who came through a link"
        color="var(--chart-2)"
      />
      <StatTile
        label="Friends who used their gift"
        value={formatCount(data.referral.stats.qualified)}
        sub="Each one earns the guest who invited them a reward, up to the limit"
        color="var(--chart-5)"
      />
    </div>
  {/if}

  <div
    class={[
      'grid gap-4',
      showClicks && showRedemptions ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'
    ]}
  >
    <StatTile
      label={data.referral ? 'Rewards sent' : 'Offers sent'}
      value={formatCount(data.stats.issued)}
      color="var(--chart-4)"
    />
    {#if showClicks}
      <StatTile
        label="Link clicks"
        value={formatCount(data.stats.clicked)}
        sub="Counted once per offer, however often a guest comes back to it"
        spark={clickSpark}
        color="var(--chart-2)"
      />
    {/if}
    {#if showRedemptions}
      <StatTile
        label="In-store redemptions"
        value={formatCount(data.stats.redeemed)}
        sub="Guests who showed their gift to staff"
        spark={redemptionSpark}
        color="var(--chart-5)"
      />
    {/if}
    <!-- chart-3 here, and no tile on this page takes chart-1: in the dark ramp
         chart-1 is the lamp itself, and the lamp belongs to the switches. -->
    <StatTile
      label={wording.rateLabel}
      value={data.stats.rate === null ? '' : formatPercent(data.stats.rate)}
      empty={data.stats.rate === null ? 'No rate yet' : undefined}
      sub={data.stats.issued === 0
        ? 'Nothing sent yet'
        : `${formatCount(data.stats.used)} of ${formatCount(data.stats.issued)} offers ${wording.counted}`}
      meter={data.stats.rate}
      color="var(--chart-3)"
    />
  </div>

  {#if hasSet}
    <OfferResults offers={data.offerStats} {showClicks} {showRedemptions} />
  {/if}

  <div class={['grid gap-4', showClicks && showRedemptions && 'lg:grid-cols-2']}>
    {#if showClicks}
      <TrendCard
        title="Link clicks"
        description="The last 30 days."
        form="bar"
        buckets={clickBuckets}
        grain={range.grain}
        color="var(--chart-2)"
        seriesLabel="Clicks"
        empty={data.stats.clicked === 0}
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
        empty={data.stats.redeemed === 0}
        emptyTitle="No in-store redemptions yet"
        emptyDescription="They appear here as guests tap “Redeem in store” in front of your staff."
      />
    {/if}
  </div>

  <MessageStages stages={data.stages} restaurantName={data.restaurant.name} />
</div>
