<script lang="ts">
  import { tick } from 'svelte';
  import { afterNavigate } from '$app/navigation';
  import { toast } from 'svelte-sonner';
  import { formatCount, formatPercent } from '#lib/format.js';
  import { USE_WORDING, redeemsInStore, redeemsOnline } from '#lib/redemption.js';
  import { sendsEmail, sendsSms } from '#lib/sms.js';
  import { bucketSum, buildBuckets, rangeFor } from '#lib/dashboard/series.js';
  import Seo from '#lib/components/seo.svelte';
  import StatTile from '#lib/components/dashboard/stat-tile.svelte';
  import TrendCard from '#lib/components/dashboard/trend-card.svelte';
  import { SERIES } from '#lib/components/dashboard/series-colors.js';
  import ChannelSwitch from '#lib/components/broadcasts/channel-switch.svelte';
  import MessageStages from '#lib/components/broadcasts/message-stages.svelte';
  import OfferResults from '#lib/components/broadcasts/offer-results.svelte';
  import OfferSet from '#lib/components/broadcasts/offer-set.svelte';
  import { Badge } from '#lib/components/ui/badge/index.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import { Input } from '#lib/components/ui/input/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import * as Field from '#lib/components/ui/field/index.js';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import PauseIcon from '@lucide/svelte/icons/circle-pause';
  import { formIssue, succeeded } from '#lib/remote-forms.js';
  import {
    addOffer,
    moveOffer,
    restoreOffer,
    retireOffer,
    saveCap,
    saveOffer,
    toggle,
    toggleReminderText,
    toggleReviewText,
    toggleText
  } from './automations.remote';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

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
  // The last small form's refusal (a switch, a move, a retirement); the offer
  // dialogs keep theirs. Another automation opens on this same page, so a
  // navigation clears it.
  let message = $state<string | null>(null);
  afterNavigate(() => (message = null));

  // One instance per restaurant and automation: another opens on this same page,
  // and Kit keeps a form's issues and result for the visit.
  let key = $derived(`${data.restaurant.slug}/${data.type}`);
  let cap = $derived(saveCap.for(data.restaurant.slug));
  let capMessage = $derived(formIssue(cap) ?? cap.fields.cap.issues()?.[0]?.message);
  // The two doors of the automation's own switch, which never stand at once.
  let turnOn = $derived(toggle.for(`${key}/on`));
  let turnOff = $derived(toggle.for(`${key}/off`));
  let textSwitch = $derived(toggleText.for(key));
  let reminderTextSwitch = $derived(toggleReminderText.for(key));
  let reviewTextSwitch = $derived(toggleReviewText.for(key));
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

  // A refusal is announced where it lands: the form that asked is further down.
  let alert = $state<HTMLElement | null>(null);
  async function refused(refusal: string | null) {
    message = refusal;
    await tick();
    if (refusal) alert?.focus();
  }

  let offOpen = $state(false);
  let toggling = $derived(turnOn.pending > 0 || turnOff.pending > 0);

  /** Turns the automation on or off and toasts; a refusal goes to the page's alert. */
  const announce =
    (success: string): Parameters<typeof toggle.enhance>[0] =>
    async (form) => {
      const switched = await succeeded(form);
      refused(switched ? null : (form.fields.allIssues()?.[0]?.message ?? null));
      if (!switched) return;
      offOpen = false;
      toast.success(success);
    };

  // Its refusal stays beside the field.
  const saveLimit: Parameters<typeof saveCap.enhance>[0] = async (form) => {
    if (await succeeded(form)) toast.success('Reward limit saved.');
  };
</script>

<!-- The automation every form here names, beside the restaurant. -->
{#snippet identity(form: typeof turnOn)}
  <input {...form.fields.slug.as('hidden', data.restaurant.slug)} />
  <input {...form.fields.type.as('hidden', data.type)} />
{/snippet}

<Seo title={copy.title} description="An always-on campaign." noindex />

<div class="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 pt-7 pb-14 sm:px-6 sm:pb-20">
  {#if message}
    <Alert.Root variant="destructive" bind:ref={alert} tabindex={-1}>
      <CircleAlertIcon />
      <Alert.Description>{message}</Alert.Description>
    </Alert.Root>
  {/if}

  {#if paused}
    <Alert.Root role="status">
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
        <h2 class="font-display text-3xl text-balance sm:text-4xl">{copy.title}</h2>
        <!-- Paused outranks active: nothing is sent while the restaurant is paused. -->
        <Badge
          variant={paused ? 'alert' : data.active ? 'ink' : 'off'}
          lit={!paused && data.active}
        >
          {paused ? 'Paused' : data.active ? 'Active' : 'Off'}
        </Badge>
      </div>
      <p class="mt-2 max-w-[62ch] text-small leading-relaxed text-pretty text-muted-foreground">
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
              <form {...turnOff.enhance(announce(`${copy.title} turned off.`))}>
                {@render identity(turnOff)}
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
        <form {...turnOn.enhance(announce(`${copy.title} is on.`))}>
          {@render identity(turnOn)}
          <Button type="submit" variant="cta-charcoal" size="cta-sm" pending={toggling}>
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
      title={data.referral ? 'The reward' : undefined}
      slug={data.restaurant.slug}
      type={data.type}
      forms={{
        save: saveOffer,
        add: addOffer,
        move: moveOffer,
        retire: retireOffer,
        restore: restoreOffer
      }}
      onrefusal={refused}
    />

    <div class="flex flex-col gap-4">
      <Card.Root class="gap-4 [--card-spacing:--spacing(6)]">
        <Card.Header>
          <Card.Title level={3}>How it’s sent</Card.Title>
          <!-- A standing sentence: who can get texts. Who a switch would reach
               right now is said when it is turned on, in its dialog. -->
          <Card.Description class="text-caption leading-snug text-pretty">
            Texts go only to guests who agreed to them, and cost money to send.
          </Card.Description>
        </Card.Header>
        <!-- Each message has its own switch and its own audience sentence. -->
        <Card.Content class="flex flex-col divide-y divide-muted">
          <!-- Read from `channels`: a campaign on 'sms' sends no email. On a phone the
               chip drops under the sentence rather than squeezing it. -->
          <div
            class="flex items-center gap-4 py-3.5 max-sm:flex-col max-sm:items-start max-sm:gap-2"
          >
            <div class="min-w-0 flex-1">
              <p class="text-small font-bold">Email</p>
              <p class="mt-0.5 text-caption leading-snug text-muted-foreground">
                {#if emails}
                  {copy.emailAudience}
                {:else}
                  This campaign is set to send by text only, so no email goes out.
                {/if}
              </p>
            </div>
            <!-- Not a control: email cannot be turned off here, so it is said, not switched. -->
            {#if emails}
              <Badge variant="plain">Always on</Badge>
            {:else}
              <Badge variant="off">Off</Badge>
            {/if}
          </div>
          <ChannelSwitch
            form={textSwitch}
            slug={data.restaurant.slug}
            type={data.type}
            onrefusal={refused}
            on={sendsSms(data.channels)}
            label="{copy.title} by text"
            hint={data.referral
              ? 'The invite and each reward, alongside the email, to guests who agreed to texts.'
              : 'Sent alongside the email, to guests who agreed to texts.'}
            audience={data.audience.own}
          />
          {#if data.reminderChannels !== null && data.audience.reminder !== null}
            <ChannelSwitch
              form={reminderTextSwitch}
              slug={data.restaurant.slug}
              type={data.type}
              onrefusal={refused}
              on={sendsSms(data.reminderChannels)}
              label="Reminder texts"
              hint="A follow-up a few days later if the offer goes unused, by text as well as email."
              audience={data.audience.reminder}
            />
          {/if}
          {#if data.reviewChannels !== null && data.audience.review !== null}
            <ChannelSwitch
              form={reviewTextSwitch}
              slug={data.restaurant.slug}
              type={data.type}
              onrefusal={refused}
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
            <Card.Title level={3}>Reward limit</Card.Title>
            <Card.Description class="text-caption leading-snug">
              One reward for each friend who joins and uses their welcome gift, up to this many for
              any one guest.
            </Card.Description>
          </Card.Header>
          <Card.Content>
            <form {...cap.enhance(saveLimit)} class="flex flex-wrap items-end gap-3">
              <input {...cap.fields.slug.as('hidden', data.restaurant.slug)} />
              <input {...cap.fields.type.as('hidden', data.type)} />
              <Field.Field class="w-36" data-invalid={capMessage ? true : undefined}>
                <Field.FieldLabel for="reward-cap">Rewards per guest</Field.FieldLabel>
                <Input
                  {...cap.fields.cap.as('number', data.referral.cap)}
                  id="reward-cap"
                  inputmode="numeric"
                  min="1"
                  max={data.referral.capMax}
                  step="1"
                  required
                  aria-invalid={capMessage ? true : undefined}
                  aria-describedby={capMessage ? 'reward-cap-error' : undefined}
                />
              </Field.Field>
              <Button type="submit" variant="cta-charcoal" size="cta-sm" pending={cap.pending > 0}>
                {#if cap.pending > 0}<Spinner data-icon="inline-start" />{/if}
                Save
              </Button>
            </form>
            {#if capMessage}
              <p id="reward-cap-error" class="mt-2 text-caption text-destructive">{capMessage}</p>
            {/if}
          </Card.Content>
        </Card.Root>
      {/if}
    </div>
  </div>

  <!-- Each figure names its own frame, so no paragraph has to explain them. -->
  <Card.Title level={3} class="mt-2">How it’s doing</Card.Title>

  {#if data.referral}
    <!-- The funnel above the reward's own figures. No sparks: these are all-time counts. -->
    <div class="grid gap-4 sm:grid-cols-3">
      <StatTile
        label="Guests invited"
        value={formatCount(data.referral.stats.invited)}
        frame="all time"
        sub="Sent their personal link"
        color={SERIES.sent}
      />
      <StatTile
        label="Friends joined"
        value={formatCount(data.referral.stats.joined)}
        frame="all time"
        sub="New guests who came through a link"
        color={SERIES.signups}
      />
      <StatTile
        label="Friends who used their gift"
        value={formatCount(data.referral.stats.qualified)}
        frame="all time"
        sub="Each one earns the guest who invited them a reward, up to the limit"
        color={SERIES.redemptions}
      />
    </div>
  {/if}

  <div
    class={[
      'grid gap-4',
      showClicks && showRedemptions ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'
    ]}
  >
    <!-- The shared series colours: no tile here takes chart-1, which in the dark
         ramp is the lamp itself, and the lamp belongs to the switches. -->
    <StatTile
      label={data.referral ? 'Rewards sent' : 'Offers sent'}
      value={formatCount(data.stats.issued)}
      frame="all time"
      color={SERIES.sent}
    />
    {#if showClicks}
      <StatTile
        label="Link clicks"
        value={formatCount(data.stats.clicked)}
        frame="all time"
        sub="Counted once per offer, however often a guest comes back to it"
        spark={clickSpark}
        color={SERIES.clicks}
      />
    {/if}
    {#if showRedemptions}
      <StatTile
        label="In-store redemptions"
        value={formatCount(data.stats.redeemed)}
        frame="all time"
        sub="Guests who showed their gift to staff"
        spark={redemptionSpark}
        color={SERIES.redemptions}
      />
    {/if}
    <StatTile
      label={wording.rateLabel}
      value={data.stats.rate === null ? '' : formatPercent(data.stats.rate)}
      frame="all time"
      empty={data.stats.rate === null ? 'No rate yet' : undefined}
      sub={data.stats.issued === 0
        ? 'Nothing sent yet'
        : `${formatCount(data.stats.used)} of ${formatCount(data.stats.issued)} offers ${wording.counted}`}
      meter={data.stats.rate}
      color={SERIES.rate}
    />
  </div>

  {#if hasSet}
    <OfferResults offers={data.offerStats} {showClicks} {showRedemptions} />
  {/if}

  <div class={['grid gap-4', showClicks && showRedemptions && 'lg:grid-cols-2']}>
    {#if showClicks}
      <TrendCard
        title="Link clicks by day"
        description="Last 30 days"
        level={4}
        form="bar"
        buckets={clickBuckets}
        grain={range.grain}
        color={SERIES.clicks}
        seriesLabel="Clicks"
        empty={data.stats.clicked === 0}
        emptyTitle="No link clicks yet"
        emptyDescription="They appear here as guests use the online door of their gift."
      />
    {/if}
    {#if showRedemptions}
      <TrendCard
        title="In-store redemptions by day"
        description="Last 30 days"
        level={4}
        form="bar"
        buckets={redemptionBuckets}
        grain={range.grain}
        color={SERIES.redemptions}
        seriesLabel="Redemptions"
        empty={data.stats.redeemed === 0}
        emptyTitle="No in-store redemptions yet"
        emptyDescription="They appear here as guests tap “Redeem in store” in front of your staff."
      />
    {/if}
  </div>

  <MessageStages stages={data.stages} restaurantName={data.restaurant.name} />
</div>
