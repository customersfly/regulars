<script lang="ts">
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Textarea } from '$lib/components/ui/textarea';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Card from '$lib/components/ui/card';
  import * as Field from '$lib/components/ui/field';
  import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import MailIcon from '@lucide/svelte/icons/mail';
  import MessageSquareIcon from '@lucide/svelte/icons/message-square';
  import PauseIcon from '@lucide/svelte/icons/circle-pause';
  import ChannelSwitch from './channel-switch.svelte';
  import EmailPreview from '$lib/components/messages/email-preview.svelte';
  import SmsPreview from '$lib/components/messages/sms-preview.svelte';
  import TrendCard from '$lib/components/dashboard/trend-card.svelte';
  import { bucketSum, buildBuckets, rangeFor } from '$lib/dashboard/series';
  import { sendsEmail, sendsSms } from '$lib/sms';
  import type { AutomationCopy } from '$lib/server/automation-routes';
  import type { AutomationPreview } from '$lib/server/automation-preview';
  import type { AutomationStats } from '$lib/server/campaign-stats';
  import type { AvgCheck } from '$lib/dashboard/stats';

  /**
   * One automation's own page: what it sends, what it says, who gets it, and
   * how it is doing.
   *
   * Both surfaces render this — `/admin/restaurants/[id]/campaigns/automations/…`
   * and `/dashboard/[slug]/campaigns/automations/…` — from the same
   * `automationPageData`, so an admin looking at a restaurant sees the page its
   * owner sees.
   *
   * ## The previews are the point
   *
   * Before this page the welcome and birthday messages had no preview surface
   * anywhere in the app: an owner edited the wording in a two-row textarea and
   * the first person to read the result was a guest. Every panel below is
   * rendered by the same template function the real send calls, so what is on
   * screen cannot drift from what goes out.
   */

  interface Props {
    /** Back to the campaigns list, labelled for whichever surface this is. */
    backHref: string;
    backLabel: string;
    copy: AutomationCopy;
    description: string;
    /** The optional checkout promo code the messages carry beside the link. */
    promoCode: string | null;
    status: string;
    /** The restaurant is paused, so nothing here is sending whatever it says. */
    paused: boolean;
    /** `campaign.channels` verbatim — 'email' | 'sms' | 'both'. */
    channels: string;
    /** `campaign.reminderChannels` verbatim, same three values. */
    reminderChannels: string;
    /** Welcome only: `campaign.reviewChannels`, same three values. */
    reviewChannels: string;
    /** Welcome carries three stages, birthday two. */
    preview: AutomationPreview | null;
    stats: AutomationStats;
    /**
     * What the redemptions without a check were priced at, and where that came
     * from. Source `'none'` means revenue can only be what was rung up.
     */
    avgCheck: AvgCheck;
    /** Who the automation's own text reaches — see `ownMessageAudience`. */
    smsAudience: string;
    /**
     * Who the reminder texts reach, which is a different set: they are sent by
     * the hourly job off offers already inside its window, so switching them
     * on texts guests who are already on the list. Null when the automation
     * sends no reminder.
     */
    reminderAudience: string | null;
    /**
     * Who the review-request texts reach — mostly guests from here on, since
     * the redemption itself sends them, plus anyone who redeemed inside the
     * backstop window without one. Null when the automation sends no review
     * request.
     */
    reviewAudience: string | null;
    /** Today in the restaurant's zone, as the chart's days are keyed. */
    today: string;
    form: Record<string, unknown> | null;
  }

  let {
    backHref,
    backLabel,
    copy,
    description,
    promoCode,
    status,
    paused,
    channels,
    reminderChannels,
    reviewChannels,
    preview,
    stats,
    avgCheck,
    smsAudience,
    reminderAudience,
    reviewAudience,
    today,
    form
  }: Props = $props();

  const num = new Intl.NumberFormat('en-US');
  const pct = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 0 });
  const money = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0
  });

  // Both halves of the answer from the same column. A campaign on 'sms' sends
  // no email, and the row below used to announce that email was on regardless.
  let emails = $derived(sendsEmail(channels));
  let texts = $derived(sendsSms(channels));
  let reminderTexts = $derived(sendsSms(reminderChannels));
  let reviewTexts = $derived(sendsSms(reviewChannels));

  let active = $derived(status === 'active');
  let message = $derived(form && 'message' in form ? (form.message as string) : null);
  let offOpen = $state(false);

  // 30 days, one bucket each. The server fetched a slightly wider window so
  // neither edge is clipped; `bucketSum` takes the days it needs and treats an
  // absent day as the zero it genuinely is for a flow.
  const range = rangeFor('30d');
  let buckets = $derived(bucketSum(stats.redemptions, buildBuckets(today, range)));

  /**
   * Posts a form and says what happened.
   *
   * `reset: false`, unlike the offer library's add form: this edits something
   * that already exists, and resetting would blank the box the owner is looking
   * at rather than leave their saved text in it.
   *
   * The toast is why this wraps `enhance` at all — before it a save was silent,
   * and the only way to know it had landed was that nothing went wrong.
   *
   * `closes` dismisses the confirmation as the request goes out.
   * `AlertDialog.Action` closes on click by itself, but only while it *is* the
   * button — given `type="submit"` inside a form it becomes the form's
   * submitter and that behaviour goes with it, leaving the dialog sitting open
   * over the answer.
   */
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

<div class="flex flex-col gap-6">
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

  <!--
    A pause outranks everything else on this page. `canEmail` and `canSms` both
    refuse while `restaurant.pausedAt` is set, so every message below is being
    previewed rather than sent — and without saying so the page reads "Active"
    over mail that is going nowhere.
  -->
  {#if paused}
    <Alert.Root>
      <PauseIcon />
      <Alert.Title>This restaurant is paused</Alert.Title>
      <Alert.Description>
        Nothing below is being sent — not this automation, not any other. Signups still work and
        guests are still recorded; the messages resume when the pause is lifted.
      </Alert.Description>
    </Alert.Root>
  {/if}

  <div class="flex flex-wrap items-start justify-between gap-3">
    <div>
      <h1 class="text-xl font-semibold tracking-tight">{copy.title}</h1>
      <p class="mt-1 max-w-prose text-sm text-muted-foreground">
        {copy.subtitle}
        {#if !active && copy.canSwitchOff}
          <span class="text-foreground">Nothing is sent until you turn it on.</span>
        {/if}
      </p>
    </div>
    <div class="flex items-center gap-2">
      <!--
        Paused wins the badge. "Active" is true of the campaign row and false of
        what the guest experiences, and the guest's answer is the one an owner
        is reading this page for.
      -->
      <Badge variant={paused || !active ? 'outline' : 'secondary'} class="rounded-full">
        {paused ? 'Paused' : active ? 'Active' : 'Off'}
      </Badge>
      {#if copy.canSwitchOff}
        {#if active}
          <!--
            Only switching *off* is confirmed. Turning an automation on starts
            it doing the thing it exists for; turning it off silently stops
            guests receiving something they would otherwise have got, and
            nothing on screen afterwards says so.
          -->
          <AlertDialog.Root bind:open={offOpen}>
            <AlertDialog.Trigger>
              {#snippet child({ props })}
                <Button {...props} variant="outline" size="sm">Turn off</Button>
              {/snippet}
            </AlertDialog.Trigger>
            <AlertDialog.Content>
              <AlertDialog.Header>
                <AlertDialog.Title>Turn off the {copy.title.toLowerCase()}?</AlertDialog.Title>
                <AlertDialog.Description>
                  Guests who qualify from now on get nothing, and nobody is told. Offers already
                  sent still work until they expire. You can turn it back on whenever you like.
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
            <Button type="submit" size="sm">Turn on</Button>
          </form>
        {/if}
      {/if}
    </div>
  </div>

  <div class="grid gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]">
    <Card.Root>
      <Card.Header>
        <Card.Title class="text-base">Results</Card.Title>
        <Card.Description>All time, for this campaign only.</Card.Description>
      </Card.Header>
      <Card.Content class="flex flex-col gap-3">
        {@render stat('Revenue', money.format(stats.estimatedCents / 100))}
        {@render stat('Offers issued', num.format(stats.issued))}
        {@render stat('Redeemed', num.format(stats.redeemed))}
        {@render stat('Redemption rate', stats.rate === null ? '—' : pct.format(stats.rate))}
        <!--
          The same footnote the dashboard's revenue tile carries, and for the
          same reason: most redemptions never get an amount typed in, so the
          headline is mostly the average check doing the work. Without an
          average set there is nothing to estimate with, and the figure is only
          what was actually rung up — which the caption has to say rather than
          let "revenue" imply a completeness it does not have.
        -->
        <p class="text-xs text-muted-foreground">
          {#if avgCheck.source === 'configured'}
            Estimated · {money.format(stats.recordedCents / 100)} of it recorded from checks, the
            rest priced at your {money.format(avgCheck.cents / 100)} average check.
          {:else if avgCheck.source === 'recorded'}
            Estimated · {money.format(stats.recordedCents / 100)} of it recorded from checks, the
            rest priced at {money.format(avgCheck.cents / 100)} — the average of the
            {num.format(avgCheck.sampleSize)} checks recorded across the restaurant.
          {:else}
            Only what staff rang up at redemption. Set an average check to estimate the rest.
          {/if}
        </p>
      </Card.Content>
    </Card.Root>

    <TrendCard
      title="Redemptions"
      description="The last 30 days."
      form="bar"
      {buckets}
      grain={range.grain}
      color="var(--chart-2)"
      seriesLabel="Redeemed"
      format={(v) => num.format(v)}
      empty={stats.redeemed === 0}
      emptyTitle="No redemptions yet"
      emptyDescription="They appear here as guests bring their offers in."
    />
  </div>

  <Card.Root>
    <Card.Header>
      <Card.Title class="text-base">What the guest gets</Card.Title>
      <Card.Description>
        Rendered by the same templates that send the real thing. The name, code and link are
        stand-ins; everything else is exactly what goes out.
      </Card.Description>
    </Card.Header>
    <Card.Content class="flex flex-col gap-8">
      {#each preview?.stages ?? [] as stage (stage.label)}
        <div class="flex flex-col gap-3">
          <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 class="text-sm font-medium">{stage.label}</h2>
            <p class="text-xs text-muted-foreground">{stage.when}</p>
          </div>
          {#if stage.blocked}
            <!--
              Rendered but never sent. Saying so beside the preview is the
              honest form: hiding the stage would leave an owner wondering
              whether it exists, and showing it unmarked promises a message
              their guests will not get.
            -->
            <p
              class="rounded-lg border border-dashed px-3 py-2 text-xs leading-relaxed text-muted-foreground"
            >
              {stage.blocked}
            </p>
          {/if}
          <div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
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
        </div>
      {/each}
    </Card.Content>
  </Card.Root>

  <Card.Root>
    <Card.Header>
      <Card.Title class="text-base">The offer</Card.Title>
    </Card.Header>
    <Card.Content>
      <form
        method="post"
        action="?/save"
        use:enhance={announce('Offer saved. New guests get the new wording.')}
      >
        <Field.FieldGroup>
          <Field.Field>
            <Field.FieldLabel for="description">What the guest is given</Field.FieldLabel>
            <Textarea
              id="description"
              name="description"
              rows={2}
              value={description}
              placeholder={copy.placeholder}
              required
            />
            <Field.FieldDescription>
              Shown to guests exactly as written. Changing it changes what <em>new</em> guests
              receive — offers already sent keep the wording they were sent with.
            </Field.FieldDescription>
          </Field.Field>
          <Field.Field>
            <Field.FieldLabel for="promoCode">Promo code</Field.FieldLabel>
            <Input
              id="promoCode"
              name="promoCode"
              value={promoCode ?? ''}
              maxlength={16}
              placeholder="BOGOPIZZA"
              class="w-48 uppercase"
            />
            <Field.FieldDescription>
              Optional — the code guests enter at your ordering checkout. Printed in the message
              beside the ordering link; leave it empty to send the link alone.
            </Field.FieldDescription>
          </Field.Field>
          <Button type="submit" variant="outline" size="sm" class="w-fit">Save offer</Button>
        </Field.FieldGroup>
      </form>
    </Card.Content>
  </Card.Root>

  <Card.Root>
    <Card.Header>
      <Card.Title class="text-base">How it's sent</Card.Title>
      <Card.Description>{smsAudience} Texts cost money to send.</Card.Description>
    </Card.Header>
    <Card.Content class="flex flex-col gap-3">
      <!--
        Read from `channels`, not hardcoded. 'sms' is a value the toggle code
        handles explicitly, and a row that always said "Email — On" announced a
        message that campaign never sends. The copy is per-campaign too: "every
        guest on your list has one" is true of the welcome offer and false of
        the birthday offer, which reaches only guests who gave a birthday.
      -->
      <div class="flex items-center justify-between gap-4 rounded-lg border px-3 py-2.5">
        <div>
          <p class="text-sm font-medium">Email</p>
          <p class="text-xs text-muted-foreground">
            {#if emails}
              {copy.emailAudience}
            {:else}
              This campaign is set to send by text only, so no email goes out.
            {/if}
          </p>
        </div>
        <Badge variant={emails ? 'secondary' : 'outline'} class="rounded-full">
          {emails ? 'On' : 'Off'}
        </Badge>
      </div>

      <ChannelSwitch
        action="?/toggleText"
        on={texts}
        label="{copy.title} by text"
        hint="Sent alongside the email, to guests who agreed to texts."
        audience={smsAudience}
      />

      <!--
        Each follow-up stage gets its own switch: a welcome text is asked for
        at the moment a guest hands over their number, a reminder arrives days
        later unprompted, and a review request follows a redemption the guest
        just made. Turning one on must not silently start another — which is
        also why each dialog carries its own audience sentence; the two stages
        reach different people at different moments.
      -->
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
          hint="Sent the moment a guest redeems, by text as well as email."
          audience={reviewAudience ?? smsAudience}
        />
      {/if}
    </Card.Content>
  </Card.Root>
</div>

{#snippet stat(label: string, value: string)}
  <div class="flex items-baseline justify-between gap-3">
    <span class="text-sm text-muted-foreground">{label}</span>
    <span class="font-mono text-lg font-medium tabular-nums">{value}</span>
  </div>
{/snippet}
