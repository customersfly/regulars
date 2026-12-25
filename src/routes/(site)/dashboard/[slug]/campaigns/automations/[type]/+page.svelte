<script lang="ts">
  import { toast } from 'svelte-sonner';
  import { countOf, formatCount, formatPercent } from '#lib/format.js';
  import { USE_WORDING, redeemsInStore, redeemsOnline } from '#lib/redemption.js';
  import { sendsEmail, sendsSms } from '#lib/sms.js';
  import Seo from '#lib/components/seo.svelte';
  import StatTile from '#lib/components/stat-tile.svelte';
  import { AUTOMATION_COPY } from '#lib/components/campaigns/automation-cards.svelte';
  import GiftSet from '#lib/components/campaigns/gift-set.svelte';
  import MessagePreviews from '#lib/components/campaigns/message-previews.svelte';
  import PartnerCodes from '#lib/components/campaigns/partner-codes.svelte';
  import TextSwitch from '#lib/components/campaigns/text-switch.svelte';
  import UndeliveredNotice from '#lib/components/campaigns/undelivered-notice.svelte';
  import { fieldIssues, formIssue } from '#lib/components/admin/issues.js';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
  import { Badge } from '#lib/components/ui/badge/index.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import * as Field from '#lib/components/ui/field/index.js';
  import { Input } from '#lib/components/ui/input/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CirclePauseIcon from '@lucide/svelte/icons/circle-pause';
  import {
    getAutomation,
    getTextSwitchCount,
    saveRewardCap,
    switchOn,
    switchText,
  } from './automation.remote';
  import type { PageProps } from './$types';

  let { data, params }: PageProps = $props();

  let r = $derived(data.restaurant);
  const a = $derived(await getAutomation({ slug: data.restaurant.slug, type: params.type }));
  let copy = $derived(AUTOMATION_COPY[a.type]);
  let key = $derived(`${r.slug}/${a.type}`);
  // Keyed to the restaurant and automation: the switcher and the other automations reuse this page.
  let forms = $derived({ on: switchOn.for(key), cap: saveRewardCap.for(key) });
  let wording = $derived(USE_WORDING[a.redemption]);
  let referral = $derived(a.type === 'referral');

  const SUBTITLES = {
    welcome: 'Sent the moment a guest joins your VIP list. Always on: it is what they joined for.',
    birthday: 'Sent on a guest’s birthday, to guests who gave you one.',
    referral:
      'A guest who joined at your restaurant is invited to share a personal link after using their welcome gift. When a friend they invite uses theirs, the guest gets this reward.',
  };
  const EMAIL_AUDIENCE = {
    welcome: 'Every guest who joins is emailed this.',
    birthday: 'Emailed to guests who gave you their birthday, on the day.',
    referral: 'The invite and each reward are emailed.',
  };
  const PLACEHOLDERS = {
    welcome: 'A free tiramisu on your next visit',
    birthday: 'A free dessert for your birthday',
    referral: '$5 off $15',
  };

  /** The text switch's dialog, in words: who the next run would text. */
  function audience(column: 'channels' | 'reminderChannels' | 'reviewChannels') {
    return (n: number) => {
      if (column === 'channels' && a.type === 'welcome') {
        return 'Nobody already on your list is texted by this. The welcome text goes out as guests join, to those who agree to texts.';
      }
      if (column === 'channels' && a.type === 'birthday') {
        return 'Nobody is texted at once. From now on, guests who agreed to texts also get a text on their birthday.';
      }
      const window = {
        channels: 'the invite window',
        reminderChannels: 'the reminder window',
        reviewChannels: 'the review request window',
      }[column];
      const now =
        n === 0
          ? `Nobody is inside ${window} right now, so nothing goes out at once.`
          : `${countOf(n, 'guest')} ${n === 1 ? 'is' : 'are'} inside ${window} now and would be texted on the next hourly run, not only guests from here on.`;
      const rewards =
        column === 'channels' ? ' Each reward a guest earns from now on goes by text too.' : '';
      return `${now}${rewards}`;
    };
  }

  let offOpen = $state(false);
  let toggling = $derived(forms.on.pending > 0);
  let capIssue = $derived(fieldIssues(forms.cap).cap);
</script>

<Seo title={copy.title} description="An always-on campaign." noindex />

<div class="flex flex-col gap-5">
  <a
    href="/dashboard/{r.slug}/campaigns"
    class="flex w-fit items-center gap-1.5 text-caption font-medium text-muted-foreground hover:text-foreground"
  >
    <ArrowLeftIcon class="size-4" aria-hidden="true" />
    All campaigns
  </a>

  {#if r.paused}
    <Alert.Root role="status">
      <CirclePauseIcon />
      <Alert.Title>Your restaurant is paused</Alert.Title>
      <Alert.Description>
        Nothing below is going out, and nor is anything else automated. Signups still work, and the
        messages resume when the pause is lifted.
      </Alert.Description>
    </Alert.Root>
  {/if}

  {#if formIssue(forms.on)}
    <Alert.Root variant="destructive">
      <CircleAlertIcon />
      <Alert.Description>{formIssue(forms.on)}</Alert.Description>
    </Alert.Root>
  {/if}

  <div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
    <div>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
        <!-- `h2`: the layout's band is the page's `h1`. -->
        <h2 class="font-display text-3xl text-balance sm:text-4xl">{copy.title}</h2>
        <Badge variant={r.paused ? 'alert' : a.active ? 'ink' : 'off'} lit={!r.paused && a.active}>
          {r.paused ? 'Paused' : a.active ? 'Active' : 'Off'}
        </Badge>
      </div>
      <p class="mt-2 max-w-[62ch] text-small leading-relaxed text-pretty text-muted-foreground">
        {SUBTITLES[a.type]}
        {#if !a.active}
          <span class="text-foreground">Nothing is sent until you turn it on.</span>
        {/if}
      </p>
    </div>

    {#if a.canSwitchOff}
      {#if a.active}
        <!-- Only switching off is confirmed: guests silently stop receiving something. -->
        <AlertDialog.Root bind:open={offOpen}>
          <AlertDialog.Trigger>
            {#snippet child({ props })}
              <Button {...props} variant="cta-outline" size="cta-sm">Turn it off</Button>
            {/snippet}
          </AlertDialog.Trigger>
          <AlertDialog.Content>
            <AlertDialog.Header>
              <AlertDialog.Title>Turn off the {copy.title.toLowerCase()}?</AlertDialog.Title>
              <AlertDialog.Description>
                Guests who qualify from now on get nothing, and nobody is told. Gifts already sent
                keep working. You can turn it back on whenever you like.
              </AlertDialog.Description>
            </AlertDialog.Header>
            <AlertDialog.Footer>
              <AlertDialog.Cancel variant="cta-outline" size="cta-sm">
                Keep it on
              </AlertDialog.Cancel>
              <form
                {...forms.on.enhance(async ({ submit }) => {
                  const done = await submit();
                  offOpen = false;
                  if (done) toast.success(`${copy.title} turned off.`);
                })}
              >
                <input {...forms.on.fields.slug.as('hidden', r.slug)} />
                <input {...forms.on.fields.type.as('hidden', a.type)} />
                <input {...forms.on.fields.on.as('hidden', 'false')} />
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
          {...forms.on.enhance(async ({ submit }) => {
            if (await submit()) toast.success(`${copy.title} is on.`);
          })}
        >
          <input {...forms.on.fields.slug.as('hidden', r.slug)} />
          <input {...forms.on.fields.type.as('hidden', a.type)} />
          <input {...forms.on.fields.on.as('hidden', 'true')} />
          <Button type="submit" variant="cta-charcoal" size="cta-sm" pending={toggling}>
            {#if toggling}<Spinner data-icon="inline-start" />{/if}
            Turn it on
          </Button>
        </form>
      {/if}
    {/if}
  </div>

  <!-- What an owner changes first, then how it is doing, then the messages themselves. -->
  <div class="grid gap-4 lg:grid-cols-[1.5fr_1fr] lg:items-start">
    <Card.Root class="gap-4 [--card-spacing:--spacing(6)] max-sm:[--card-spacing:--spacing(4)]">
      <Card.Header>
        <Card.Title level={3}>
          {referral ? 'The reward' : a.giftLimit > 1 ? 'The gifts' : 'The gift'}
        </Card.Title>
        <Card.Description class="text-caption leading-snug text-pretty">
          {#if a.giftLimit > 1}
            Every guest who joins chooses one of these, shown in this order. Up to {a.giftLimit}.
          {:else}
            What every message below hands the guest.
          {/if}
          Changing a gift changes what guests get from now on; a gift already sent keeps the words
          it went out with.
        </Card.Description>
      </Card.Header>
      <Card.Content>
        <GiftSet
          gifts={a.gifts}
          set={a.campaignId}
          slug={r.slug}
          limit={a.giftLimit}
          redemption={a.redemption}
          label={referral ? 'reward' : `${a.type} gift`}
          placeholder={PLACEHOLDERS[a.type]}
          usedWord={wording.counted}
        />
      </Card.Content>
    </Card.Root>

    <div class="flex flex-col gap-4">
      <Card.Root class="gap-4 [--card-spacing:--spacing(6)] max-sm:[--card-spacing:--spacing(4)]">
        <Card.Header>
          <Card.Title level={3}>How it’s sent</Card.Title>
          <Card.Description class="text-caption leading-snug text-pretty">
            Texts go only to guests who agreed to them, and cost money to send.
          </Card.Description>
        </Card.Header>
        <Card.Content class="flex flex-col divide-y divide-muted">
          <div
            class="flex items-center gap-4 py-3.5 max-sm:flex-col max-sm:items-start max-sm:gap-2"
          >
            <div class="min-w-0 flex-1">
              <p class="text-small font-bold">Email</p>
              <p class="mt-0.5 text-caption leading-snug text-muted-foreground">
                {sendsEmail(a.channels)
                  ? EMAIL_AUDIENCE[a.type]
                  : 'This goes by text only, so no email goes out.'}
              </p>
            </div>
            <!-- Stated, not switched: email cannot be turned off here. -->
            <Badge variant={sendsEmail(a.channels) ? 'plain' : 'off'}>
              {sendsEmail(a.channels) ? 'Always on' : 'Off'}
            </Badge>
          </div>
          {@render textRow(
            'channels',
            a.channels,
            `${copy.title} by text`,
            referral
              ? 'The invite and each reward, as well as the email.'
              : 'As well as the email, to guests who agreed to texts.',
          )}
          {#if a.reminderChannels}
            {@render textRow(
              'reminderChannels',
              a.reminderChannels,
              'Reminder texts',
              'The reminder a few days later, if the gift is still unused.',
            )}
          {/if}
          {#if a.reviewChannels}
            {@render textRow(
              'reviewChannels',
              a.reviewChannels,
              'Review request texts',
              `Follows a day or two after a guest ${wording.engagement}.`,
            )}
          {/if}
        </Card.Content>
      </Card.Root>

      {#if referral && a.rewardCap !== null}
        <Card.Root class="gap-4 [--card-spacing:--spacing(6)] max-sm:[--card-spacing:--spacing(4)]">
          <Card.Header>
            <Card.Title level={3}>Reward limit</Card.Title>
            <Card.Description class="text-caption leading-snug text-pretty">
              One reward for each friend who joins and uses their welcome gift, up to this many for
              any one guest.
            </Card.Description>
          </Card.Header>
          <Card.Content>
            <form
              novalidate
              class="flex flex-wrap items-start gap-3"
              {...forms.cap.enhance(async ({ submit }) => {
                if (await submit()) toast.success('Reward limit saved.');
              })}
            >
              <input {...forms.cap.fields.slug.as('hidden', r.slug)} />
              <Field.Field class="w-40" data-invalid={capIssue ? true : undefined}>
                <Field.FieldLabel for="reward-cap">Rewards per guest</Field.FieldLabel>
                <Input
                  id="reward-cap"
                  {...forms.cap.fields.cap.as('number', a.rewardCap)}
                  inputmode="numeric"
                  min="1"
                  max={a.rewardCapMax}
                  step="1"
                />
              </Field.Field>
              <Button
                type="submit"
                variant="cta-charcoal"
                size="cta-sm"
                class="sm:mt-7.5"
                pending={forms.cap.pending > 0}
              >
                {#if forms.cap.pending > 0}<Spinner data-icon="inline-start" />{/if}
                Save limit
              </Button>
              {#if capIssue}
                <Field.FieldError class="basis-full">{capIssue}</Field.FieldError>
              {/if}
            </form>
          </Card.Content>
        </Card.Root>
      {/if}
    </div>
  </div>

  <Card.Title level={3} class="mt-2">How it’s doing</Card.Title>

  {#if a.funnel}
    <!-- The programme's funnel above its rewards' figures. All-time counts, so no sparks. -->
    <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <StatTile
        label="Guests invited"
        value={formatCount(a.funnel.invited)}
        frame="all time"
        sub="Sent their personal link"
        color="var(--chart-2)"
      />
      <StatTile
        label="Friends joined"
        value={formatCount(a.funnel.joined)}
        frame="all time"
        sub="New guests who came through a link"
        color="var(--chart-4)"
      />
      <StatTile
        label="Friends who used their gift"
        value={formatCount(a.funnel.qualified)}
        frame="all time"
        sub="Each earns the guest who invited them a reward, up to the limit"
        color="var(--chart-5)"
      />
      <StatTile
        label="Rewards earned"
        value={formatCount(a.funnel.rewarded)}
        frame="all time"
        color="var(--chart-3)"
      />
    </div>
  {/if}

  <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
    <StatTile
      label={referral ? 'Rewards sent' : 'Gifts sent'}
      value={formatCount(a.figures.issued)}
      frame="all time"
      sub="{countOf(a.figures.sent, 'message')} delivered"
      color="var(--chart-2)"
    />
    {#if redeemsOnline(a.redemption)}
      <StatTile
        label="Link clicks"
        value={formatCount(a.figures.clicked)}
        frame="all time"
        sub="Counted once per gift, however often a guest comes back"
        color="var(--chart-4)"
      />
    {/if}
    {#if redeemsInStore(a.redemption)}
      <StatTile
        label="In-store redemptions"
        value={formatCount(a.figures.redeemed)}
        frame="all time"
        sub="Guests who showed their gift to your staff"
        color="var(--chart-5)"
      />
    {/if}
    <StatTile
      label={wording.rateLabel}
      value={a.figures.rate === null ? '' : formatPercent(a.figures.rate)}
      frame="all time"
      empty={a.figures.rate === null ? 'No rate yet' : undefined}
      sub={
        a.figures.issued === 0
          ? 'Nothing sent yet'
          : `${formatCount(a.figures.used)} of ${formatCount(a.figures.issued)} ${wording.counted}`
      }
      meter={a.figures.rate}
      color="var(--foreground)"
    />
  </div>
  {#if a.figures.failed > 0}
    <UndeliveredNotice failed={a.figures.failed} />
  {/if}

  {#if a.partners.length}
    <PartnerCodes partners={a.partners} slug={r.slug} />
  {/if}

  <MessagePreviews stages={a.previews} restaurantName={r.name} />
</div>

{#snippet textRow(
  column: 'channels' | 'reminderChannels' | 'reviewChannels',
  channels: string,
  label: string,
  hint: string,
)}
  <TextSwitch
    form={switchText.for(`${key}/${column}`)}
    hidden={{ slug: r.slug, type: a.type, column }}
    on={sendsSms(channels)}
    {label}
    {hint}
    count={() => getTextSwitchCount({ slug: r.slug, type: a.type, column })}
    audience={audience(column)}
  />
{/snippet}
