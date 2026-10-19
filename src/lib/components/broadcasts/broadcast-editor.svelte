<script lang="ts" module>
  /** The composer's own forms, by the name the page's outcome is read under. */
  export type ComposerForm = 'save' | 'start' | 'cancel' | 'remove' | 'test';
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  import { toast } from 'svelte-sonner';
  import { broadcastPerMinute } from '#lib/constants.js';
  import { countOf, formatCount, listAnd } from '#lib/format.js';
  import { redeemsInStore, type Redemption } from '#lib/redemption.js';
  import { brandLead, gsm7, septets, sendsEmail, sendsSms, smsTail } from '#lib/sms.js';
  import { hostOf } from '#lib/utils.js';
  import { dateTimeLocalInZone, zonedDateFormat } from '#lib/wall-clock.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import { Input } from '#lib/components/ui/input/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import { Textarea } from '#lib/components/ui/textarea/index.js';
  import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import * as Field from '#lib/components/ui/field/index.js';
  import * as NativeSelect from '#lib/components/ui/native-select/index.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import PlusIcon from '@lucide/svelte/icons/plus';
  import Segmented from '#lib/components/dashboard/segmented.svelte';
  import EmailPreview from '#lib/components/messages/email-preview.svelte';
  import SmsPreview from '#lib/components/messages/sms-preview.svelte';
  import OfferDialog from './offer-dialog.svelte';
  import type { RemoteForm } from '$app/server';
  import type { BroadcastSummary, LibraryOffer } from '#lib/server/broadcasts.js';
  import { bound, type Keyed } from '#lib/remote-forms.js';
  import type { OfferFields } from '#lib/server/offer-schema.js';

  /** Every composer form names the restaurant and the campaign. */
  type Campaign = { slug: string; campaignId: string };
  type Draft = Campaign & {
    name: string;
    channels: string;
    smsBody: string;
    subject: string;
    body: string;
    templateId: string;
  };

  /**
   * The composer while a campaign can still change (draft, scheduled): the
   * form, the send panel, the saved email's preview. Once it has started
   * (sending, sent, stopped) it is a record: what went out and how far it got.
   *
   * Send posts the saved campaign, never the form, so it only lights when the
   * two agree. That guard is the UI's; the server sends the saved row regardless.
   */
  let {
    broadcast,
    templates,
    recipients,
    previewHtml,
    timezone,
    smsBudget,
    restaurantName,
    redemption,
    slug,
    campaignId,
    forms,
    onposted,
    campaignsPath
  }: {
    broadcast: BroadcastSummary;
    templates: LibraryOffer[];
    /** Guests the saved channels reach today, the count `startBroadcast` checks. */
    recipients: number;
    /** The saved broadcast's email, rendered by the send's own code. */
    previewHtml: string;
    /** The restaurant's IANA zone; every wall clock here lives in it. */
    timezone: string;
    /** Septets left for the text, measured on the server. */
    smsBudget: { withoutOffer: number; withOfferFloor: number; byTemplate: Record<string, number> };
    restaurantName: string;
    redemption: Redemption;
    slug: string;
    /** What the forms post as the campaign: its id, or `new` until the first save. */
    campaignId: string;
    /** The composer's writes, and the offer library's add for the "New offer" dialog. */
    forms: {
      save: Keyed<Draft, unknown>;
      start: Keyed<Campaign & { scheduledFor: string }, unknown>;
      cancel: Keyed<Campaign, unknown>;
      remove: Keyed<Campaign, unknown>;
      test: Keyed<Campaign & { to: string }, unknown>;
      addOffer: RemoteForm<OfferFields & { slug: string; name: string }, { templateId: string }>;
    };
    /** After one of the composer's forms has answered, with the campaign it posted for. */
    onposted: (form: ComposerForm, campaignId: string) => void;
    /** The campaigns list, for the record's "send again" door. */
    campaignsPath: string;
  } = $props();

  const CHANNELS: Record<BroadcastSummary['channels'], string> = {
    email: 'Email',
    both: 'Email and text',
    sms: 'Text only'
  };

  const fields = (b: BroadcastSummary) => ({
    name: b.name,
    channels: b.channels,
    smsBody: b.smsBody,
    subject: b.subject,
    body: b.body,
    templateId: b.templateId ?? ''
  });
  let saved = $derived(fields(broadcast));
  // Seeded once: the page remounts this per broadcast, and a reload (a save,
  // a new library offer) must not write over what is being typed.
  let values = $state(
    untrack(() => ({
      ...fields(broadcast),
      scheduledFor: broadcast.scheduledFor
        ? dateTimeLocalInZone(broadcast.scheduledFor, timezone)
        : ''
    }))
  );
  let timing = $state<'now' | 'later'>(untrack(() => (broadcast.scheduledFor ? 'later' : 'now')));

  let editable = $derived(broadcast.status === 'draft' || broadcast.status === 'scheduled');
  let email = $derived(sendsEmail(values.channels));
  let text = $derived(sendsSms(values.channels));
  let selected = $derived(templates.find((t) => t.id === values.templateId));
  let savedOffer = $derived(templates.find((t) => t.id === saved.templateId));

  // Anything the send would take from the saved row, the recipient count included (by channel).
  // Compared as the server stores them: a browser posts a textarea's line breaks as CRLF and
  // the save trims, so the raw strings never match after a multi-line body is saved.
  const stored = (value: string) => value.replace(/\r\n?/g, '\n').trim();
  let changed = $derived(
    (Object.keys(saved) as (keyof typeof saved)[]).some(
      (key) => stored(values[key]) !== stored(saved[key])
    )
  );
  // The preview is of the saved email, so it says when the form has moved on.
  let previewStale = $derived(
    values.subject !== saved.subject ||
      values.body !== saved.body ||
      values.templateId !== saved.templateId
  );

  let linkWord = $derived(redeemsInStore(redemption) ? 'gift link' : 'ordering link');
  let onlineHost = $derived(selected?.orderingUrl ? hostOf(selected.orderingUrl) : null);
  let linkOpens = $derived(
    redemption === 'both'
      ? `to their gift: order online${onlineHost ? ` at ${onlineHost}` : ''}, or redeem in store in front of your staff`
      : redemption === 'in-store'
        ? 'to their gift, redeemed in store in front of your staff'
        : onlineHost
          ? `to ${onlineHost}, this offer’s own link`
          : 'to your ordering site'
  );

  // A template the map lacks (just added) takes the worst-case floor, never the code-less budget.
  let smsRoom = $derived(
    values.templateId
      ? (smsBudget.byTemplate[values.templateId] ?? smsBudget.withOfferFloor)
      : smsBudget.withoutOffer
  );
  let smsUsed = $derived(septets(gsm7(values.smsBody)));
  let smsOver = $derived(smsUsed > smsRoom);
  // What the server template adds around the owner's words, in the order it adds them.
  let smsAdded = $derived(
    listAnd([
      'Your name',
      ...(values.templateId ? [`the ${linkWord}`] : []),
      ...(selected?.promoCode ? ['the code'] : []),
      '“Reply STOP to opt out”'
    ])
  );
  // The server template's parts, with a placeholder link whose length the budget counted.
  const smsText = (body: string, templateId: string, promoCode?: string | null) =>
    [brandLead(restaurantName), gsm7(body), smsTail(templateId ? '<link>' : undefined, promoCode)]
      .filter(Boolean)
      .join(' ');
  let smsPreview = $derived(smsText(values.smsBody, values.templateId, selected?.promoCode));

  // Convenience only; the server refuses a past time regardless. It ticks while a
  // time is being chosen, so a time that passes with the page open is caught here.
  let clock = $state(Date.now());
  $effect(() => {
    if (timing !== 'later') return;
    clock = Date.now();
    const id = setInterval(() => (clock = Date.now()), 30_000);
    return () => clearInterval(id);
  });
  let nowLocal = $derived(dateTimeLocalInZone(new Date(clock), timezone));
  // The picker's value is a wall clock: read as UTC and printed as UTC, it prints as typed.
  const wallClock = zonedDateFormat('UTC', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
  // A stored instant, printed in the restaurant's zone.
  let stamp = $derived(
    zonedDateFormat(timezone, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    })
  );
  let later = $derived(
    timing === 'later' && values.scheduledFor
      ? // The time and its AM/PM stay on one line.
        wallClock.format(new Date(`${values.scheduledFor}:00Z`)).replace(/\s(AM|PM)$/, ' $1')
      : null
  );
  // What the start form posts: blank is "now", the server's existing reading.
  let postedTime = $derived(timing === 'later' ? values.scheduledFor : '');

  // Why Send cannot go yet, most basic first; null when it can.
  let blocker = $derived.by(() => {
    if (!broadcast.id) return 'Save the draft to send it.';
    if (changed) return 'Save your changes to send.';
    if (recipients === 0) return 'Nobody to send to yet. Guests appear here once they join.';
    if (timing === 'later' && !values.scheduledFor) return 'Choose a time to schedule it.';
    if (timing === 'later' && values.scheduledFor < nowLocal) return 'Choose a time in the future.';
    return null;
  });
  // The switch above already says "now", so the button says who.
  let sendLabel = $derived(
    later
      ? `Schedule for ${later}`
      : timing === 'later'
        ? 'Schedule'
        : `Send to ${countOf(recipients, 'guest')}`
  );

  let total = $derived(broadcast.run?.plannedRecipients ?? 0);
  let done = $derived(
    broadcast.progress.remaining != null
      ? Math.max(total - broadcast.progress.remaining, 0)
      : broadcast.progress.worked
  );
  let perMinute = $derived(broadcastPerMinute(broadcast.channels));
  let minutesLeft = $derived(Math.max(1, Math.ceil((total - done) / perMinute)));

  let sendOpen = $state(false);
  let stopOpen = $state(false);
  let removeOpen = $state(false);

  /** Posts one form, closes its dialog once it has answered, and tells the page which answered. */
  const posting =
    (form: ComposerForm, close?: () => void) =>
    async ({ submit }: { submit: () => Promise<boolean> }) => {
      // Read before the answer: a first save moves to the saved campaign's own page.
      const postedFor = campaignId;
      await submit();
      close?.();
      onposted(form, postedFor);
    };
</script>

<!-- The restaurant and campaign every form here names. -->
{#snippet identity(form: Keyed<Campaign, unknown>)}
  <input {...form.fields.slug.as('hidden', slug)} />
  <input {...form.fields.campaignId.as('hidden', campaignId)} />
{/snippet}

<!-- The mail header the preview and the confirmation share: labels left, values right. -->
{#snippet header(rows: [string, string][])}
  <dl
    class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 rounded-xl bg-background p-4 text-caption"
  >
    {#each rows as [term, detail] (term)}
      <dt class="font-bold">{term}</dt>
      <dd class="text-pretty break-words text-muted-foreground">{detail}</dd>
    {/each}
  </dl>
{/snippet}

{#snippet emailPreview(rows: [string, string][])}
  <div class="flex flex-col gap-3">
    {@render header(rows)}
    <EmailPreview subject={saved.subject} html={previewHtml} class="h-130 rounded-xl border" />
  </div>
{/snippet}

{#snippet stopDialog(scheduled: boolean)}
  <AlertDialog.Root bind:open={stopOpen}>
    <AlertDialog.Trigger>
      {#snippet child({ props })}
        <Button {...props} variant="cta-outline" size="cta-sm" class="w-full">
          {scheduled ? 'Stop this campaign' : 'Stop sending'}
        </Button>
      {/snippet}
    </AlertDialog.Trigger>
    <AlertDialog.Content>
      <AlertDialog.Header>
        <AlertDialog.Title>Stop this campaign?</AlertDialog.Title>
        <AlertDialog.Description>
          {#if scheduled}
            It won’t go out. A stopped campaign can’t be restarted; to send later, make a new one.
          {:else}
            Nobody else will be reached. The {formatCount(broadcast.progress.sent)} already sent can’t
            be recalled.
          {/if}
        </AlertDialog.Description>
      </AlertDialog.Header>
      <AlertDialog.Footer>
        <AlertDialog.Cancel variant="cta-outline" size="cta-sm">
          {scheduled ? 'Keep it scheduled' : 'Keep sending'}
        </AlertDialog.Cancel>
        <form {...forms.cancel.enhance(posting('cancel', () => (stopOpen = false)))}>
          {@render identity(forms.cancel)}
          <AlertDialog.Action
            type="submit"
            variant="destructive"
            size="cta-sm"
            class="font-bold"
            disabled={forms.cancel.pending > 0}
          >
            {#if forms.cancel.pending > 0}<Spinner data-icon="inline-start" />{/if}
            Stop it
          </AlertDialog.Action>
        </form>
      </AlertDialog.Footer>
    </AlertDialog.Content>
  </AlertDialog.Root>
{/snippet}

{#if editable}
  <div class="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-start">
    <Card.Root class="gap-4 [--card-spacing:--spacing(6)]">
      <Card.Header>
        <Card.Title level={3}>Message</Card.Title>
        <Card.Description class="text-caption leading-snug">
          Written as plain text. Blank lines become paragraphs.
        </Card.Description>
      </Card.Header>

      <Card.Content>
        <form {...forms.save.enhance(posting('save'))}>
          {@render identity(forms.save)}
          <Field.FieldGroup>
            <Field.Field>
              <Field.FieldLabel for="name">Name</Field.FieldLabel>
              <Input
                {...bound(forms.save.fields.name.as('text'))}
                id="name"
                bind:value={values.name}
                required
              />
              <Field.FieldDescription class="text-caption leading-snug"
                >Yours, for finding it later.</Field.FieldDescription
              >
            </Field.Field>

            <Field.Field>
              <Field.FieldLabel for="channels">Send by</Field.FieldLabel>
              <NativeSelect.Root
                {...bound(forms.save.fields.channels.as('select'))}
                id="channels"
                bind:value={values.channels}
                class="w-full"
              >
                <NativeSelect.Option value="email">Email</NativeSelect.Option>
                <NativeSelect.Option value="both">Email and text</NativeSelect.Option>
                <NativeSelect.Option value="sms">Text only</NativeSelect.Option>
              </NativeSelect.Root>
              <Field.FieldDescription class="text-caption leading-snug">
                Each guest hears on the channels they agreed to: everyone gets the email, and the
                text goes to those who ticked the box for it.
              </Field.FieldDescription>
            </Field.Field>

            {#if email}
              <Field.Field>
                <Field.FieldLabel for="subject">Subject</Field.FieldLabel>
                <Input
                  {...bound(forms.save.fields.subject.as('text'))}
                  id="subject"
                  bind:value={values.subject}
                  required
                />
              </Field.Field>

              <Field.Field>
                <Field.FieldLabel for="body">Email</Field.FieldLabel>
                <Textarea
                  {...bound(forms.save.fields.body.as('text'))}
                  id="body"
                  rows={10}
                  bind:value={values.body}
                  required
                />
                <Field.FieldDescription class="text-caption leading-snug">
                  Guests see their first name above this. Don’t add a sign-off with an unsubscribe
                  link. One is added for you.
                </Field.FieldDescription>
              </Field.Field>
            {:else}
              <!-- Carried, so switching back to email keeps what was written. -->
              <input {...forms.save.fields.subject.as('hidden', values.subject)} />
              <input {...forms.save.fields.body.as('hidden', values.body)} />
            {/if}

            {#if text}
              <Field.Field data-invalid={smsOver ? true : undefined}>
                <Field.FieldLabel for="smsBody">Text message</Field.FieldLabel>
                <Textarea
                  {...bound(forms.save.fields.smsBody.as('text'))}
                  id="smsBody"
                  rows={3}
                  bind:value={values.smsBody}
                  required
                  aria-invalid={smsOver ? true : undefined}
                />
                <Field.FieldDescription class="text-caption leading-snug">
                  {#if smsOver}
                    <span class="flex items-center gap-1.5 font-medium text-destructive">
                      <CircleAlertIcon class="size-3.5 shrink-0" />
                      {smsUsed}/{smsRoom} characters. Trim it to fit one message.
                    </span>
                  {:else}
                    <span class="tabular-nums">{smsUsed}/{smsRoom} characters.</span>
                  {/if}
                  {smsAdded} are added for you, and take the rest of the one message a text can be.
                </Field.FieldDescription>
                {#if values.smsBody}
                  <!-- Live as it is typed. No segment count: the link here is a placeholder. -->
                  <div class="pt-1">
                    <SmsPreview {restaurantName} body={smsPreview} />
                  </div>
                {/if}
              </Field.Field>
            {:else}
              <input {...forms.save.fields.smsBody.as('hidden', values.smsBody)} />
            {/if}

            <Field.Field>
              <!-- The dialog fills this select, so it opens from the select's own label row. -->
              <div class="flex items-center justify-between gap-3">
                <Field.FieldLabel for="templateId">Offer</Field.FieldLabel>
                <OfferDialog
                  form={forms.addOffer}
                  hidden={{ slug }}
                  title="New offer"
                  description="Goes into your offer library too, so any one-time campaign can attach it."
                  {redemption}
                  named
                  submitLabel="Add offer"
                  onsaved={(result) => {
                    values.templateId = String(result?.templateId ?? '');
                    toast.success('Offer added and attached. Save to keep it.');
                  }}
                >
                  {#snippet trigger(props)}
                    <!-- type="button": inside the save form a bare button would submit it. -->
                    <Button
                      {...props}
                      type="button"
                      variant="ghost"
                      class="-my-1.5 -me-2 h-9 px-2 font-bold"
                    >
                      <PlusIcon data-icon="inline-start" />
                      New offer
                    </Button>
                  {/snippet}
                </OfferDialog>
              </div>
              <NativeSelect.Root
                {...bound(forms.save.fields.templateId.as('select'))}
                id="templateId"
                bind:value={values.templateId}
                class="w-full"
              >
                <NativeSelect.Option value="">No offer, just a message</NativeSelect.Option>
                {#each templates as t (t.id)}
                  <NativeSelect.Option value={t.id}>{t.name} · {t.description}</NativeSelect.Option>
                {/each}
              </NativeSelect.Root>
              <Field.FieldDescription class="text-caption leading-snug">
                With an offer, every guest gets their own tracked link {linkOpens}{selected?.promoCode
                  ? ` and the code ${selected.promoCode}`
                  : ''}. Without one, this is an announcement.
              </Field.FieldDescription>
            </Field.Field>

            <!-- Wrapped: a vertical `Field` stretches every direct child. -->
            <div>
              <Button
                type="submit"
                variant="cta-charcoal"
                size="cta-sm"
                pending={forms.save.pending > 0}
              >
                {#if forms.save.pending > 0}<Spinner data-icon="inline-start" />{/if}
                Save draft
              </Button>
            </div>
          </Field.FieldGroup>
        </form>
      </Card.Content>
    </Card.Root>

    <!-- Beside the form on a wide screen, under it on a phone: send, then what it looks like. -->
    <div class="flex flex-col gap-4">
      <Card.Root class="gap-4 [--card-spacing:--spacing(6)]">
        <Card.Header>
          <Card.Title level={3}>Send</Card.Title>
          <Card.Description class="text-caption leading-snug">
            <span class="font-bold text-foreground tabular-nums">
              {countOf(recipients, 'guest')}
            </span>
            {values.channels !== saved.channels
              ? 'reachable by the channels you last saved'
              : 'on your list right now'}
          </Card.Description>
        </Card.Header>

        <Card.Content class="flex flex-col gap-4">
          <Segmented
            options={[
              { key: 'now', label: 'Send now' },
              { key: 'later', label: 'Schedule' }
            ]}
            bind:value={timing}
            label="When to send"
            surface="card"
            fill
          />

          {#if timing === 'later'}
            <Field.Field>
              <Field.FieldLabel for="scheduledFor">Send at</Field.FieldLabel>
              <Input
                id="scheduledFor"
                type="datetime-local"
                min={nowLocal}
                bind:value={values.scheduledFor}
                class="tabular-nums"
              />
              <Field.FieldDescription class="text-caption leading-snug">
                In the restaurant’s time zone ({timezone}).
              </Field.FieldDescription>
            </Field.Field>
          {/if}

          <AlertDialog.Root bind:open={sendOpen}>
            <AlertDialog.Trigger disabled={blocker !== null}>
              {#snippet child({ props })}
                <!-- The screen's lamp, lit only when what would go out is what is on screen. -->
                <Button
                  {...props}
                  variant={blocker ? 'cta-outline' : 'cta'}
                  size="cta"
                  class="w-full"
                  aria-describedby={blocker ? 'send-blocker' : undefined}
                >
                  {sendLabel}
                  {#if !blocker}<ArrowRightIcon data-icon="inline-end" />{/if}
                </Button>
              {/snippet}
            </AlertDialog.Trigger>
            <AlertDialog.Content>
              <AlertDialog.Header>
                <AlertDialog.Title class="text-balance">
                  {later
                    ? `Schedule for ${later}?`
                    : `Send to ${countOf(recipients, 'guest')} now?`}
                </AlertDialog.Title>
                <AlertDialog.Description>
                  Once it starts it can’t be undone. You can stop it partway, but anyone already
                  reached stays reached.
                  {#if text}
                    Texts cost money to send, and a guest who replies STOP stops hearing from every
                    restaurant on our number.
                  {/if}
                </AlertDialog.Description>
              </AlertDialog.Header>
              {@render header([
                ['Send by', CHANNELS[saved.channels]],
                ...(sendsEmail(saved.channels)
                  ? [['Subject', saved.subject] as [string, string]]
                  : []),
                ...(sendsSms(saved.channels) && !sendsEmail(saved.channels)
                  ? [['Text', saved.smsBody] as [string, string]]
                  : []),
                [
                  'Offer',
                  savedOffer
                    ? `${savedOffer.name} · ${savedOffer.description}`
                    : 'None, an announcement'
                ],
                ['When', later ? `${later} (${timezone})` : 'Now'],
                [
                  'To',
                  later
                    ? `Your list when it goes out (${countOf(recipients, 'guest')} today)`
                    : countOf(recipients, 'guest')
                ]
              ])}
              {#if sendsEmail(saved.channels)}
                <p class="text-small text-muted-foreground">
                  Send yourself a test first if you haven’t.
                </p>
              {/if}
              <AlertDialog.Footer>
                <AlertDialog.Cancel variant="cta-outline" size="cta-sm">Cancel</AlertDialog.Cancel>
                <form {...forms.start.enhance(posting('start', () => (sendOpen = false)))}>
                  {@render identity(forms.start)}
                  <input {...forms.start.fields.scheduledFor.as('hidden', postedTime)} />
                  <AlertDialog.Action
                    type="submit"
                    variant="cta"
                    size="cta-sm"
                    disabled={forms.start.pending > 0}
                  >
                    {#if forms.start.pending > 0}<Spinner data-icon="inline-start" />{/if}
                    {later ? 'Schedule it' : 'Send it'}
                  </AlertDialog.Action>
                </form>
              </AlertDialog.Footer>
            </AlertDialog.Content>
          </AlertDialog.Root>
          {#if blocker}
            <p id="send-blocker" class="-mt-1 text-caption leading-snug text-muted-foreground">
              {blocker}
            </p>
          {/if}

          {#if broadcast.status === 'scheduled'}
            {@render stopDialog(true)}
          {/if}
        </Card.Content>
      </Card.Root>

      {#if email}
        <Card.Root class="gap-4 [--card-spacing:--spacing(6)]">
          <Card.Header>
            <Card.Title level={3}>Email preview</Card.Title>
            <Card.Description class="text-caption leading-snug">
              {#if !broadcast.id}
                Save the draft to see the email as a guest gets it.
              {:else if previewStale}
                As last saved. Save to see your changes here.
              {:else}
                Exactly what a guest receives.
              {/if}
            </Card.Description>
          </Card.Header>
          {#if broadcast.id}
            <Card.Content>
              {@render emailPreview([
                ['From', restaurantName],
                ['Subject', saved.subject || 'No subject yet']
              ])}
            </Card.Content>
          {/if}
        </Card.Root>

        <!-- The test is the email alone: a text test would spend money per click. -->
        {#if broadcast.id}
          <Card.Root class="gap-4 [--card-spacing:--spacing(6)]">
            <Card.Header>
              <Card.Title level={3}>Send a test</Card.Title>
              <Card.Description class="text-caption leading-snug">
                The saved email, with a sample link, to one address. Not recorded.
              </Card.Description>
            </Card.Header>
            <Card.Content>
              <form
                {...forms.test.enhance(posting('test'))}
                class="flex flex-wrap items-end gap-2.5"
              >
                {@render identity(forms.test)}
                <Field.Field class="min-w-48 flex-1">
                  <Field.FieldLabel for="to">Address</Field.FieldLabel>
                  <Input
                    {...forms.test.fields.to.as('email')}
                    id="to"
                    autocomplete="email"
                    required
                  />
                </Field.Field>
                <Button
                  type="submit"
                  variant="cta-outline"
                  size="cta-sm"
                  pending={forms.test.pending > 0}
                >
                  {#if forms.test.pending > 0}<Spinner data-icon="inline-start" />{/if}
                  Send test
                </Button>
              </form>
            </Card.Content>
          </Card.Root>
        {/if}
      {/if}

      {#if broadcast.status === 'draft' && broadcast.id}
        <AlertDialog.Root bind:open={removeOpen}>
          <AlertDialog.Trigger>
            {#snippet child({ props })}
              <Button
                {...props}
                variant="ghost"
                class="self-start px-0 font-medium text-destructive hover:bg-transparent hover:text-destructive"
              >
                Delete this draft
              </Button>
            {/snippet}
          </AlertDialog.Trigger>
          <AlertDialog.Content>
            <AlertDialog.Header>
              <AlertDialog.Title>Delete “{broadcast.name}”?</AlertDialog.Title>
              <AlertDialog.Description>
                The draft is gone for good. Nothing has been sent from it.
              </AlertDialog.Description>
            </AlertDialog.Header>
            <AlertDialog.Footer>
              <AlertDialog.Cancel variant="cta-outline" size="cta-sm">Keep it</AlertDialog.Cancel>
              <form {...forms.remove.enhance(posting('remove', () => (removeOpen = false)))}>
                {@render identity(forms.remove)}
                <AlertDialog.Action
                  type="submit"
                  variant="destructive"
                  size="cta-sm"
                  class="font-bold"
                  disabled={forms.remove.pending > 0}
                >
                  {#if forms.remove.pending > 0}<Spinner data-icon="inline-start" />{/if}
                  Delete it
                </AlertDialog.Action>
              </form>
            </AlertDialog.Footer>
          </AlertDialog.Content>
        </AlertDialog.Root>
      {/if}
    </div>
  </div>
{:else}
  <!-- A record: how far it got first, then exactly what went out. -->
  <div class="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-start">
    <Card.Root class="gap-4 [--card-spacing:--spacing(6)] lg:col-start-2 lg:row-start-1">
      <Card.Header>
        <Card.Title level={3}>
          {broadcast.status === 'sending'
            ? 'Sending now'
            : broadcast.status === 'cancelled'
              ? 'Stopped'
              : broadcast.sentAt
                ? `Sent ${stamp.format(broadcast.sentAt)}`
                : 'Sent'}
        </Card.Title>
      </Card.Header>
      <Card.Content class="flex flex-col gap-5">
        <dl class="flex flex-wrap gap-x-8 gap-y-4">
          <div class="flex flex-col-reverse gap-1">
            <dt class="text-caption text-muted-foreground">
              {total > 0 && broadcast.status === 'sending'
                ? `of ${formatCount(total)} reached`
                : 'guests reached'}
            </dt>
            <dd class="font-display text-5xl tabular-nums">
              {formatCount(broadcast.progress.sent)}
            </dd>
          </div>
          {#if sendsSms(broadcast.channels)}
            <div class="flex flex-col-reverse gap-1">
              <dt class="text-caption text-muted-foreground">texted</dt>
              <dd class="font-display text-5xl tabular-nums">
                {formatCount(broadcast.progress.smsSent)}
              </dd>
            </div>
          {/if}
          {#if broadcast.progress.failed > 0}
            <div class="flex flex-col-reverse gap-1">
              <dt class="text-caption text-destructive">couldn’t be delivered</dt>
              <dd class="font-display text-5xl text-destructive tabular-nums">
                {formatCount(broadcast.progress.failed)}
              </dd>
            </div>
          {/if}
        </dl>

        {#if broadcast.status === 'sending'}
          <p class="text-caption leading-snug text-muted-foreground">
            Sending continues on its own, so you can close this page. Roughly
            {formatCount(perMinute)} guests a minute{#if total > done}, about {countOf(
                minutesLeft,
                'minute'
              )} left{/if}.
          </p>
          {@render stopDialog(false)}
        {:else if broadcast.status === 'cancelled'}
          <p class="text-small leading-snug text-muted-foreground">
            {#if broadcast.progress.sent === 0}
              It never went out.
            {:else}
              {countOf(broadcast.progress.sent, 'guest')} got it before it stopped; nobody else will.
            {/if}
          </p>
        {:else}
          <p class="text-small leading-snug text-pretty text-muted-foreground">
            To send again, make a new one-time campaign, so each send keeps its own numbers.
          </p>
          <Button href="{campaignsPath}/new" variant="cta-outline" size="cta-sm" class="self-start">
            New one-time campaign
          </Button>
        {/if}
      </Card.Content>
    </Card.Root>

    <Card.Root class="gap-4 [--card-spacing:--spacing(6)] lg:col-start-1 lg:row-start-1">
      <Card.Header>
        <Card.Title level={3}>What went out</Card.Title>
      </Card.Header>
      <Card.Content class="flex flex-col gap-5">
        {#if sendsEmail(broadcast.channels) && broadcast.id}
          {@render emailPreview([
            ['From', restaurantName],
            ['Subject', saved.subject],
            ['Send by', CHANNELS[saved.channels]],
            ['Offer', savedOffer ? `${savedOffer.name} · ${savedOffer.description}` : 'None']
          ])}
        {:else}
          {@render header([
            ['From', restaurantName],
            ['Send by', CHANNELS[saved.channels]],
            ['Offer', savedOffer ? `${savedOffer.name} · ${savedOffer.description}` : 'None']
          ])}
        {/if}
        {#if sendsSms(broadcast.channels) && saved.smsBody}
          <SmsPreview
            {restaurantName}
            body={smsText(saved.smsBody, saved.templateId, savedOffer?.promoCode)}
          />
        {/if}
      </Card.Content>
    </Card.Root>
  </div>
{/if}
