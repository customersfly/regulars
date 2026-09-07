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
  import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import MailIcon from '@lucide/svelte/icons/mail';
  import MessageSquareIcon from '@lucide/svelte/icons/message-square';
  import MousePointerClickIcon from '@lucide/svelte/icons/mouse-pointer-click';
  import PauseIcon from '@lucide/svelte/icons/circle-pause';
  import PercentIcon from '@lucide/svelte/icons/percent';
  import SendIcon from '@lucide/svelte/icons/send';
  import StoreIcon from '@lucide/svelte/icons/store';
  import ChannelSwitch from './channel-switch.svelte';
  import EmailPreview from '$lib/components/messages/email-preview.svelte';
  import SmsPreview from '$lib/components/messages/sms-preview.svelte';
  import StatTile from '$lib/components/dashboard/stat-tile.svelte';
  import TrendCard from '$lib/components/dashboard/trend-card.svelte';
  import { bucketSum, buildBuckets, rangeFor } from '$lib/dashboard/series';
  import { sendsEmail, sendsSms } from '$lib/sms';
  import type { AutomationCopy } from '$lib/server/automation-routes';
  import type { AutomationPreview } from '$lib/server/automation-preview';
  import type { AutomationStats } from '$lib/server/campaign-stats';

  /**
   * One automation's own page: what it sends, what it says, who gets it, and
   * how it is doing.
   *
   * `/dashboard/[slug]/campaigns/automations/…` renders this from
   * `automationPageData`, and an admin opens that URL for any restaurant
   * (decisions.md §38), so an admin looking at a restaurant sees the page its
   * owner sees — the same page, not a copy of it.
   *
   * ## The previews are the point
   *
   * Before this page the welcome and birthday messages had no preview surface
   * anywhere in the app: an owner edited the wording in a two-row textarea and
   * the first person to read the result was a guest. Every panel below is
   * rendered by the same template function the real send calls, so what is on
   * screen cannot drift from what goes out.
   *
   * ## The stages are a sequence, and are drawn as one
   *
   * A welcome automation is three messages spread over a week, and the second
   * only goes out if the first is ignored. Drawn as three identical blocks in
   * one card that was legible and silent about the ordering; the numbered rail
   * is what carries it.
   */

  interface Props {
    /** Back to the campaigns list, labelled for whichever surface this is. */
    backHref: string;
    backLabel: string;
    copy: AutomationCopy;
    description: string;
    /** The optional checkout promo code the messages carry beside the link. */
    promoCode: string | null;
    /** This offer's own online destination; null means the restaurant's ordering page. */
    orderingUrl: string | null;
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
     * The restaurant's redemption mode, as the column's string. The panel
     * draws the redemption figures only where a guest could produce one, and
     * drops the click figures where nobody can.
     */
    redemption: string;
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
     * the request follows a guest's click on their ordering link, plus anyone
     * whose click is already inside the window. Null when the automation sends
     * no review request.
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
    orderingUrl,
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
  let buckets = $derived(bucketSum(stats.clicks, buildBuckets(today, range)));
  // The same buckets as a shape, for the tile above the chart.
  let clickSpark = $derived(buckets.map((b) => b.value));
  let redemptionBuckets = $derived(bucketSum(stats.redemptions, buildBuckets(today, range)));
  let redemptionSpark = $derived(redemptionBuckets.map((b) => b.value));

  // Which doors the restaurant's links have. Both tiles for `both`, one for
  // the others — a click tile on a counter restaurant would sit at zero
  // forever and read as a campaign that is not working.
  let showClicks = $derived(redemption !== 'in-store');
  let showRedemptions = $derived(redemption === 'in-store' || redemption === 'both');
  let tileCount = $derived(2 + (showClicks ? 1 : 0) + (showRedemptions ? 1 : 0));
  // The guest's act, in the owner's terms: a counter restaurant's guests have
  // no ordering link to use.
  let usesGift = $derived(showRedemptions ? 'uses their gift' : 'uses their ordering link');

  // The count `stats.rate` is over — the same choice `automationTotals` made.
  let rated = $derived(
    showClicks && showRedemptions ? stats.used : showRedemptions ? stats.redeemed : stats.clicked
  );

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

  <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
    <div>
      <!-- `h2`, not `h1`: the page that renders this already has one — the
           dashboard layout's header band names the restaurant — so a second
           would leave the page with two top-level headings and no way to tell
           which is the subject. -->
      <h2 class="font-display text-2xl font-semibold tracking-tight sm:text-3xl">{copy.title}</h2>
      <p class="mt-1.5 max-w-prose text-sm leading-relaxed text-muted-foreground">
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
          <!--
            Only switching *off* is confirmed. Turning an automation on starts
            it doing the thing it exists for; turning it off silently stops
            guests receiving something they would otherwise have got, and
            nothing on screen afterwards says so.
          -->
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

  <!--
    The same tiles the results dashboard uses, from the same component: an
    automation's numbers and the restaurant's numbers are read by one person
    across two tabs, and two shapes for "a number and the rate under it" is one
    shape too many. Scoped to this campaign, all time — the chart below is the
    30-day window.
  -->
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
    <StatTile
      icon={SendIcon}
      label="Offers sent"
      value={num.format(stats.issued)}
      color="var(--chart-2)"
    />
    {#if showClicks}
      <StatTile
        icon={MousePointerClickIcon}
        label="Link clicks"
        value={num.format(stats.clicked)}
        sub="Counted once per offer, however often a guest comes back to it"
        spark={clickSpark}
        color="var(--chart-1)"
      />
    {/if}
    {#if showRedemptions}
      <StatTile
        icon={StoreIcon}
        label="In-store redemptions"
        value={num.format(stats.redeemed)}
        sub="Guests who showed their gift to staff"
        spark={redemptionSpark}
        color="var(--chart-5)"
      />
    {/if}
    <StatTile
      icon={PercentIcon}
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
          <!-- The rail: a numbered node per stage, and a dashed line standing
               for the wait until the next one. `aria-hidden` because the
               ordinal is already carried by the <ol> itself. -->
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

          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h4 class="font-display text-base font-semibold tracking-tight">{stage.label}</h4>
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
          </div>
        </li>
      {/each}
    </ol>
  </section>

  <Card.Root>
    <Card.Header>
      <Card.Title class="font-display text-base font-semibold tracking-tight">The offer</Card.Title>
      <Card.Description>
        What every message above hands the guest. It is the same offer in all of them.
      </Card.Description>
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
              Shown to guests exactly as written. Changing it changes what <em>new</em> guests receive
              — offers already sent keep the wording they were sent with.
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
              class="w-48 font-mono tracking-wider uppercase"
            />
            <Field.FieldDescription>
              Optional — the code guests enter at your ordering checkout{showRedemptions
                ? ', or that your staff key into the till'
                : ''}. Printed in the message beside the link and on the gift page; leave it empty
              to send the link alone.
            </Field.FieldDescription>
          </Field.Field>
          {#if showClicks}
            <Field.Field>
              <Field.FieldLabel for="orderingUrl">Link</Field.FieldLabel>
              <Input
                id="orderingUrl"
                name="orderingUrl"
                type="url"
                value={orderingUrl ?? ''}
                placeholder="https://order.yourrestaurant.com/tiramisu"
              />
              <Field.FieldDescription>
                Optional — where this offer's online link lands, such as the item's own page or a
                link that applies the discount. Leave it empty to use your ordering site. Offers
                already sent keep the link they were sent with.
              </Field.FieldDescription>
            </Field.Field>
          {/if}
          <Button type="submit" variant="outline" size="sm" class="w-fit rounded-full">
            Save offer
          </Button>
        </Field.FieldGroup>
      </form>
    </Card.Content>
  </Card.Root>

  <Card.Root>
    <Card.Header>
      <Card.Title class="font-display text-base font-semibold tracking-tight">
        How it's sent
      </Card.Title>
      <Card.Description>{smsAudience} Texts cost money to send.</Card.Description>
    </Card.Header>
    <Card.Content class="flex flex-col gap-2.5">
      <!--
        Read from `channels`, not hardcoded. 'sms' is a value the toggle code
        handles explicitly, and a row that always said "Email — On" announced a
        message that campaign never sends. The copy is per-campaign too: "every
        guest on your list has one" is true of the welcome offer and false of
        the birthday offer, which reaches only guests who gave a birthday.
      -->
      <div class="flex items-center justify-between gap-4 rounded-xl border px-3.5 py-3">
        <div class="flex min-w-0 items-start gap-3">
          <span
            class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"
            aria-hidden="true"
          >
            <MailIcon class="size-4" />
          </span>
          <div class="min-w-0">
            <p class="text-sm font-medium">Email</p>
            <p class="text-xs leading-relaxed text-muted-foreground">
              {#if emails}
                {copy.emailAudience}
              {:else}
                This campaign is set to send by text only, so no email goes out.
              {/if}
            </p>
          </div>
        </div>
        <span
          class="shrink-0 rounded-full px-2.5 py-1 text-xs font-medium {emails
            ? 'bg-primary/20 text-primary-ink'
            : 'bg-muted text-muted-foreground'}"
        >
          {emails ? 'On' : 'Off'}
        </span>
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
          hint="Follows a day or two after a guest {usesGift}, by text as well as email."
          audience={reviewAudience ?? smsAudience}
        />
      {/if}
    </Card.Content>
  </Card.Root>
</div>
