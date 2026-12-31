<script lang="ts" module>
  import type { Channels } from '#lib/server/db/schema.js';

  export const CHANNEL_LABELS: Record<Channels, string> = {
    email: 'Email',
    both: 'Email and text',
    sms: 'Text only',
  };

  /** The composer's view of a saved campaign: the fields it edits. */
  export interface Draft {
    id: string;
    name: string;
    status: string;
    channels: Channels;
    subject: string;
    body: string;
    smsBody: string;
    templateId: string | null;
    scheduledFor: Date | null;
    /** The gift it carries, retired or not. */
    gifts: (LibraryGift & { retiredAt: Date | null })[];
  }

  export interface LibraryGift {
    id: string;
    name: string;
    description: string;
    promoCode: string | null;
  }
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  import { toast } from 'svelte-sonner';
  import { countOf, zoneLabel } from '#lib/format.js';
  import { dropped, gsm7, segments, septets, sendsEmail, sendsSms } from '#lib/sms.js';
  import { dateTimeLocalInZone, zonedDateFormat } from '#lib/wall-clock.js';
  import Segmented from '#lib/components/segmented.svelte';
  import { fieldIssues, fieldName, formIssue } from '#lib/components/admin/issues.js';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import * as Field from '#lib/components/ui/field/index.js';
  import { Input } from '#lib/components/ui/input/index.js';
  import * as NativeSelect from '#lib/components/ui/native-select/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import { Textarea } from '#lib/components/ui/textarea/index.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import MailIcon from '@lucide/svelte/icons/mail';
  import type { Snippet } from 'svelte';
  import type { RemoteForm } from '$app/server';

  type Form<Fields extends Record<string, string>> = Omit<RemoteForm<Fields, unknown>, 'for'>;
  type Keyed = { slug: string; id: string };

  /**
   * A one-off campaign while it can still change (a draft or a schedule): the message, who it
   * reaches, when it goes, and a live preview. Send and Schedule start the SAVED campaign, so
   * they light only when what is on screen is what was saved. Every refusal is the server's.
   */
  let {
    slug,
    draft,
    library,
    audience,
    open,
    smsBudget,
    restaurantName,
    timezone,
    forms,
    preview,
  }: {
    slug: string;
    /** Null for a campaign not yet saved. */
    draft: Draft | null;
    library: LibraryGift[];
    /** Guests reachable today, by channels. */
    audience: Record<Channels, number>;
    /** The channels this site has a provider for. */
    open: { email: boolean; sms: boolean };
    /** Septets left for the owner's words, with no gift or with each gift's code and link. */
    smsBudget: { none: number; byGift: Record<string, number> };
    restaurantName: string;
    /** The restaurant's zone: the schedule is a time on its clock. */
    timezone: string;
    forms: {
      save: Form<
        Keyed & {
          name: string;
          channels: string;
          subject: string;
          body: string;
          smsBody: string;
          templateId: string;
        }
      >;
      send: Form<Keyed>;
      schedule: Form<Keyed & { when: string }>;
      cancel: Form<Keyed>;
      remove: Form<Keyed>;
      test: Omit<
        RemoteForm<
          {
            slug: string;
            channels: Channels;
            subject?: string;
            body?: string;
            templateId?: string;
          },
          { to: string }
        >,
        'for'
      >;
    };
    /** The preview, given what the composer holds; rendered beside the form. */
    preview: Snippet<
      [{ channels: Channels; subject: string; body: string; smsBody: string; templateId: string }]
    >;
  } = $props();

  const fields = (d: Draft | null) => ({
    name: d?.name ?? '',
    channels: d?.channels ?? ('email' as Channels),
    subject: d?.subject ?? '',
    body: d?.body ?? '',
    smsBody: d?.smsBody ?? '',
    templateId: d?.templateId ?? '',
  });
  let saved = $derived(fields(draft));
  // Seeded once: the page remounts this per campaign, and a refresh must not overwrite typing.
  let values = $state(untrack(() => fields(draft)));
  let timing = $state<'now' | 'later'>(untrack(() => (draft?.scheduledFor ? 'later' : 'now')));
  let when = $state(
    untrack(() => (draft?.scheduledFor ? dateTimeLocalInZone(draft.scheduledFor, timezone) : '')),
  );

  // As the server stores them: a browser posts a textarea's line breaks as CRLF and the save trims.
  const stored = (value: string) => value.replace(/\r\n?/g, '\n').trim();
  let changed = $derived(
    (Object.keys(saved) as (keyof typeof saved)[]).some(
      (key) => stored(values[key]) !== stored(saved[key]),
    ),
  );

  let email = $derived(sendsEmail(values.channels));
  let text = $derived(sendsSms(values.channels));
  let smsRoom = $derived(
    values.templateId ? (smsBudget.byGift[values.templateId] ?? smsBudget.none) : smsBudget.none,
  );
  let smsUsed = $derived(septets(gsm7(values.smsBody)));
  let smsOver = $derived(smsUsed > smsRoom);
  // Retired since the draft was saved: the library no longer lists it.
  let retiredGift = $derived(draft?.gifts.find((g) => g.retiredAt !== null));
  let savedGift = $derived(library.find((g) => g.id === saved.templateId));
  let reach = $derived(audience[saved.channels]);

  // The preview follows the typing, a moment behind it, so each keystroke is not a request.
  let previewed = $state(untrack(() => ({ ...fields(draft) })));
  $effect(() => {
    const next = { ...values };
    const timer = setTimeout(() => (previewed = next), 400);
    return () => clearTimeout(timer);
  });

  // The picker's value is a wall clock: read as UTC and printed as UTC, it prints as typed.
  const wallClock = zonedDateFormat('UTC', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  let later = $derived(
    timing === 'later' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(when)
      ? wallClock.format(new Date(`${when}:00Z`))
      : null,
  );
  let scheduledAt = $derived(
    draft?.scheduledFor ? dateTimeLocalInZone(draft.scheduledFor, timezone) : null,
  );
  let soonest = $derived(dateTimeLocalInZone(new Date(Date.now() + 60_000), timezone));

  // Why Send cannot go yet, most basic first; null when it can. The server checks again.
  let blocker = $derived.by(() => {
    if (!draft) return 'Save the draft to send it.';
    if (changed) return 'Save your changes to send them.';
    if (retiredGift) return 'The gift here was retired. Choose another and save.';
    if (!(sendsEmail(saved.channels) && open.email) && !(sendsSms(saved.channels) && open.sms))
      return 'This site cannot send on this campaign’s channels yet. Ask your operator.';
    if (reach === 0)
      return 'Nobody on your list can be sent this yet. Change how it is sent, or wait for more guests to join.';
    if (timing === 'later' && !later) return 'Choose a date and time to schedule it.';
    if (timing === 'later' && when === scheduledAt) return 'Choose another time to move it.';
    if (sendsSms(saved.channels) && smsOver)
      return 'Shorten the text to fit one message, then save.';
    return null;
  });
  let sendLabel = $derived(
    timing === 'later'
      ? later
        ? `Schedule for ${later}`
        : 'Schedule'
      : `Send to ${countOf(reach, 'guest')}`,
  );

  let saveIssues = $derived(fieldIssues(forms.save));
  let startRefusal = $derived(formIssue(timing === 'later' ? forms.schedule : forms.send));
  let whenIssue = $derived(fieldIssues(forms.schedule).when);
  let sendOpen = $state(false);
  let refocusWhen = false;
  let stopOpen = $state(false);
  let removeOpen = $state(false);
  let starting = $derived(forms.send.pending + forms.schedule.pending > 0);
</script>

<!-- The mail header the confirmation shows: labels left, values right. -->
{#snippet header(rows: [string, string][])}
  <dl
    class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 rounded-xl bg-muted p-4 text-caption"
  >
    {#each rows as [term, detail] (term)}
      <dt class="font-bold">{term}</dt>
      <dd class="text-pretty break-words text-muted-foreground">{detail}</dd>
    {/each}
  </dl>
{/snippet}

{#snippet hiddenKey(form: Form<Keyed>)}
  <input {...form.fields.slug.as('hidden', slug)} />
{/snippet}

<div class="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-start">
  <div class="flex min-w-0 flex-col gap-4">
    <Card.Root class="gap-4 [--card-spacing:--spacing(6)] max-sm:[--card-spacing:--spacing(4)]">
      <Card.Header>
        <Card.Title level={3}>Message</Card.Title>
        <Card.Description class="text-caption leading-snug">
          Plain text. A blank line starts a new paragraph.
        </Card.Description>
      </Card.Header>
      <Card.Content>
        <form
          novalidate
          {...forms.save.enhance(async ({ submit }) => {
            if (await submit()) toast.success('Draft saved.');
          })}
        >
          <input {...forms.save.fields.slug.as('hidden', slug)} />
          <Field.FieldGroup>
            {#if formIssue(forms.save)}
              <Alert.Root variant="destructive">
                <CircleAlertIcon />
                <Alert.Description>{formIssue(forms.save)}</Alert.Description>
              </Alert.Root>
            {/if}

            <Field.Field data-invalid={saveIssues.name ? true : undefined}>
              <Field.FieldLabel for="name">Name</Field.FieldLabel>
              <Input
                id="name"
                name={fieldName(forms.save, 'name')}
                bind:value={values.name}
                placeholder="For example: Slow Tuesday"
                aria-invalid={saveIssues.name ? true : undefined}
              />
              <Field.FieldDescription>
                Yours, for finding it later. Guests never see it.
              </Field.FieldDescription>
              <Field.FieldError errors={[{ message: saveIssues.name }]} />
            </Field.Field>

            <Field.Field>
              <Field.FieldLabel for="channels">Send by</Field.FieldLabel>
              <NativeSelect.Root
                id="channels"
                name={fieldName(forms.save, 'channels')}
                bind:value={values.channels}
                class="w-full"
              >
                <NativeSelect.Option value="email">Email</NativeSelect.Option>
                <NativeSelect.Option value="both">Email and text</NativeSelect.Option>
                <NativeSelect.Option value="sms">Text only</NativeSelect.Option>
              </NativeSelect.Root>
              <Field.FieldDescription>
                Each guest hears only on the channels they agreed to:
                <span class="tabular-nums">
                  {countOf(audience[values.channels], 'guest')}
                </span>
                on {CHANNEL_LABELS[values.channels].toLowerCase()} today.
              </Field.FieldDescription>
            </Field.Field>

            {#if email}
              <Field.Field data-invalid={saveIssues.subject ? true : undefined}>
                <Field.FieldLabel for="subject">Subject</Field.FieldLabel>
                <Input
                  id="subject"
                  name={fieldName(forms.save, 'subject')}
                  bind:value={values.subject}
                  aria-invalid={saveIssues.subject ? true : undefined}
                />
                <Field.FieldError errors={[{ message: saveIssues.subject }]} />
              </Field.Field>

              <Field.Field data-invalid={saveIssues.body ? true : undefined}>
                <Field.FieldLabel for="body">Email</Field.FieldLabel>
                <Textarea
                  id="body"
                  name={fieldName(forms.save, 'body')}
                  rows={10}
                  bind:value={values.body}
                  aria-invalid={saveIssues.body ? true : undefined}
                />
                <Field.FieldDescription>
                  Guests see their first name above this, and the unsubscribe link below it.
                </Field.FieldDescription>
                <Field.FieldError errors={[{ message: saveIssues.body }]} />
              </Field.Field>
            {:else}
              <!-- Carried, so switching back to email keeps what was written. -->
              <input type="hidden" name={fieldName(forms.save, 'subject')} value={values.subject} />
              <input type="hidden" name={fieldName(forms.save, 'body')} value={values.body} />
            {/if}

            {#if text}
              <Field.Field data-invalid={saveIssues.smsBody || smsOver ? true : undefined}>
                <Field.FieldLabel for="smsBody">Text message</Field.FieldLabel>
                <Textarea
                  id="smsBody"
                  name={fieldName(forms.save, 'smsBody')}
                  rows={3}
                  bind:value={values.smsBody}
                  aria-invalid={saveIssues.smsBody || smsOver ? true : undefined}
                />
                <Field.FieldDescription>
                  <span class={['tabular-nums', smsOver && 'font-bold text-destructive']}>
                    {smsUsed} of {smsRoom} characters
                  </span>
                  ({countOf(segments(gsm7(values.smsBody)), 'message')} on its own). Your name{values.templateId
                    ? ', the gift link and its code'
                    : ''}
                  and “Reply STOP to opt out” are added for you, and the whole text must fit one
                  message.
                  {#if dropped(values.smsBody)}
                    Texts cannot carry emoji, some symbols or letters that are not Latin, so those
                    are left out.
                  {/if}
                </Field.FieldDescription>
                {#if saveIssues.smsBody}
                  <Field.FieldError errors={[{ message: saveIssues.smsBody }]} />
                {:else if smsOver}
                  <Field.FieldError>
                    Shorten it by {countOf(smsUsed - smsRoom, 'character')} to fit one message.
                  </Field.FieldError>
                {/if}
              </Field.Field>
            {:else}
              <input type="hidden" name={fieldName(forms.save, 'smsBody')} value={values.smsBody} />
            {/if}

            <Field.Field data-invalid={saveIssues.templateId ? true : undefined}>
              <Field.FieldLabel for="templateId">Gift</Field.FieldLabel>
              <NativeSelect.Root
                id="templateId"
                name={fieldName(forms.save, 'templateId')}
                bind:value={values.templateId}
                class="w-full"
                aria-invalid={saveIssues.templateId ? true : undefined}
              >
                <NativeSelect.Option value="">No gift, just a message</NativeSelect.Option>
                {#each library as gift (gift.id)}
                  <NativeSelect.Option value={gift.id}>
                    {gift.name} · {gift.description}
                  </NativeSelect.Option>
                {/each}
                <!-- Still posted, so the save refuses it by name instead of dropping it. -->
                {#if retiredGift}
                  <NativeSelect.Option value={retiredGift.id}>
                    {retiredGift.name} · {retiredGift.description} (retired)
                  </NativeSelect.Option>
                {/if}
              </NativeSelect.Root>
              <Field.FieldDescription>
                With a gift, every guest gets their own link to it{values.templateId &&
                library.find((g) => g.id === values.templateId)?.promoCode
                  ? ' and its code'
                  : ''}. Add gifts in the gift library on the Campaigns page.
              </Field.FieldDescription>
              <Field.FieldError errors={[{ message: saveIssues.templateId }]} />
            </Field.Field>

            <div class="flex flex-wrap items-center gap-3">
              <Button
                type="submit"
                variant="cta-charcoal"
                size="cta-sm"
                pending={forms.save.pending > 0}
              >
                {#if forms.save.pending > 0}<Spinner data-icon="inline-start" />{/if}
                {draft ? 'Save changes' : 'Save draft'}
              </Button>
              {#if draft && changed}
                <p class="text-caption text-muted-foreground">Unsaved changes</p>
              {/if}
            </div>
          </Field.FieldGroup>
        </form>
      </Card.Content>
    </Card.Root>

    {#if draft?.status === 'draft'}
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
            <AlertDialog.Title>Delete “{draft.name}”?</AlertDialog.Title>
            <AlertDialog.Description>
              The draft is gone for good. Nothing has been sent from it.
            </AlertDialog.Description>
          </AlertDialog.Header>
          {#if formIssue(forms.remove)}
            <Alert.Root variant="destructive">
              <CircleAlertIcon />
              <Alert.Description>{formIssue(forms.remove)}</Alert.Description>
            </Alert.Root>
          {/if}
          <AlertDialog.Footer>
            <AlertDialog.Cancel variant="cta-outline" size="cta-sm">Keep it</AlertDialog.Cancel>
            <form
              {...forms.remove.enhance(async ({ submit }) => {
                if (await submit()) toast.success('Draft deleted.');
              })}
            >
              {@render hiddenKey(forms.remove)}
              <AlertDialog.Action
                type="submit"
                variant="destructive"
                size="cta-sm"
                disabled={forms.remove.pending > 0}
              >
                {#if forms.remove.pending > 0}<Spinner data-icon="inline-start" />{/if}
                Delete the draft
              </AlertDialog.Action>
            </form>
          </AlertDialog.Footer>
        </AlertDialog.Content>
      </AlertDialog.Root>
    {/if}
  </div>

  <!-- Beside the form on a wide screen, under it on a phone: send, then what it looks like. -->
  <div class="flex min-w-0 flex-col gap-4">
    <Card.Root class="gap-4 [--card-spacing:--spacing(6)] max-sm:[--card-spacing:--spacing(4)]">
      <Card.Header>
        <Card.Title level={3}>Send</Card.Title>
        <Card.Description class="text-caption leading-snug">
          {#if draft?.status === 'scheduled' && draft.scheduledFor}
            Scheduled for
            {zonedDateFormat(timezone, {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
            }).format(draft.scheduledFor)}. You can still change it, move it or stop it.
          {:else}
            <span class="font-bold text-foreground tabular-nums">{countOf(reach, 'guest')}</span>
            on the channels you saved, right now.
          {/if}
        </Card.Description>
      </Card.Header>
      <Card.Content class="flex flex-col gap-4">
        <Segmented
          options={[
            { key: 'now', label: 'Send now' },
            { key: 'later', label: 'Schedule' },
          ]}
          bind:value={timing}
          label="When to send"
          surface="card"
          fill
        />

        {#if timing === 'later'}
          <Field.Field data-invalid={whenIssue ? true : undefined}>
            <Field.FieldLabel for="when">Send at</Field.FieldLabel>
            <Input
              id="when"
              type="datetime-local"
              min={soonest}
              bind:value={when}
              class="tabular-nums"
              aria-invalid={whenIssue ? true : undefined}
            />
            <Field.FieldDescription>
              On your restaurant’s clock: {zoneLabel(timezone)}.
            </Field.FieldDescription>
            {#if whenIssue}<Field.FieldError>{whenIssue}</Field.FieldError>{/if}
          </Field.Field>
        {/if}

        {#if startRefusal}
          <Alert.Root variant="destructive">
            <CircleAlertIcon />
            <Alert.Description>{startRefusal}</Alert.Description>
          </Alert.Root>
        {/if}

        <AlertDialog.Root bind:open={sendOpen}>
          <AlertDialog.Trigger disabled={blocker !== null}>
            {#snippet child({ props })}
              <!-- The screen's lamp, lit only when what would go out is what is on screen. -->
              <Button
                {...props}
                variant={blocker ? 'cta-outline' : 'cta'}
                size="cta"
                class="w-full whitespace-normal"
                aria-describedby={blocker ? 'send-blocker' : undefined}
              >
                {sendLabel}
                {#if !blocker}<ArrowRightIcon data-icon="inline-end" />{/if}
              </Button>
            {/snippet}
          </AlertDialog.Trigger>
          <AlertDialog.Content
            onCloseAutoFocus={(event) => {
              // A refused time is fixed in the field, not on the button that opened this.
              if (!refocusWhen) return;
              refocusWhen = false;
              event.preventDefault();
              document.getElementById('when')?.focus();
            }}
          >
            <AlertDialog.Header>
              <AlertDialog.Title class="text-balance">
                {later && timing === 'later'
                  ? `Schedule for ${later}?`
                  : `Send to ${countOf(reach, 'guest')} now?`}
              </AlertDialog.Title>
              <AlertDialog.Description>
                Once it starts it cannot be undone. You can stop it partway, but a guest already
                reached keeps the message.
                {#if sendsSms(saved.channels)}
                  Texts cost money to send, and a guest who replies STOP stops getting texts from
                  every restaurant on this number.
                {/if}
              </AlertDialog.Description>
            </AlertDialog.Header>
            {@render header([
              ['Send by', CHANNEL_LABELS[saved.channels]],
              ...(sendsEmail(saved.channels)
                ? [['Subject', saved.subject] as [string, string]]
                : []),
              ...(!sendsEmail(saved.channels) ? [['Text', saved.smsBody] as [string, string]] : []),
              [
                'Gift',
                savedGift ? `${savedGift.name} · ${savedGift.description}` : 'None, just news',
              ],
              ['When', timing === 'later' && later ? `${later}, ${zoneLabel(timezone)}` : 'Now'],
              [
                'To',
                timing === 'later'
                  ? `Your list when it goes out (${countOf(reach, 'guest')} today)`
                  : countOf(reach, 'guest'),
              ],
            ])}
            <AlertDialog.Footer>
              <AlertDialog.Cancel variant="cta-outline" size="cta-sm">Not yet</AlertDialog.Cancel>
              {#if timing === 'later'}
                <form
                  {...forms.schedule.enhance(async ({ submit }) => {
                    const done = await submit();
                    refocusWhen = !done && Boolean(fieldIssues(forms.schedule).when);
                    sendOpen = false;
                    if (done) toast.success(`Scheduled for ${later}.`);
                  })}
                >
                  {@render hiddenKey(forms.schedule)}
                  <input {...forms.schedule.fields.when.as('hidden', when)} />
                  <AlertDialog.Action type="submit" variant="cta" size="cta-sm" disabled={starting}>
                    {#if starting}<Spinner data-icon="inline-start" />{/if}
                    Schedule it
                  </AlertDialog.Action>
                </form>
              {:else}
                <form
                  {...forms.send.enhance(async ({ submit }) => {
                    const done = await submit();
                    sendOpen = false;
                    if (done) toast.success('Sending. You can leave this page: it carries on.');
                  })}
                >
                  {@render hiddenKey(forms.send)}
                  <AlertDialog.Action type="submit" variant="cta" size="cta-sm" disabled={starting}>
                    {#if starting}<Spinner data-icon="inline-start" />{/if}
                    Send it now
                  </AlertDialog.Action>
                </form>
              {/if}
            </AlertDialog.Footer>
          </AlertDialog.Content>
        </AlertDialog.Root>
        {#if blocker}
          <p id="send-blocker" class="-mt-1 text-caption leading-snug text-muted-foreground">
            {blocker}
          </p>
        {/if}

        {#if draft?.status === 'scheduled'}
          <AlertDialog.Root bind:open={stopOpen}>
            <AlertDialog.Trigger>
              {#snippet child({ props })}
                <Button {...props} variant="cta-outline" size="cta-sm" class="w-full">
                  Stop this campaign
                </Button>
              {/snippet}
            </AlertDialog.Trigger>
            <AlertDialog.Content>
              <AlertDialog.Header>
                <AlertDialog.Title>Stop this campaign?</AlertDialog.Title>
                <AlertDialog.Description>
                  It will not go out. A stopped campaign cannot be restarted: to send it later, make
                  a new one.
                </AlertDialog.Description>
              </AlertDialog.Header>
              {#if formIssue(forms.cancel)}
                <Alert.Root variant="destructive">
                  <CircleAlertIcon />
                  <Alert.Description>{formIssue(forms.cancel)}</Alert.Description>
                </Alert.Root>
              {/if}
              <AlertDialog.Footer>
                <AlertDialog.Cancel variant="cta-outline" size="cta-sm">
                  Keep it scheduled
                </AlertDialog.Cancel>
                <form
                  {...forms.cancel.enhance(async ({ submit }) => {
                    if (!(await submit())) return;
                    stopOpen = false;
                    toast.success('Stopped. It will not go out.');
                  })}
                >
                  {@render hiddenKey(forms.cancel)}
                  <AlertDialog.Action
                    type="submit"
                    variant="destructive"
                    size="cta-sm"
                    disabled={forms.cancel.pending > 0}
                  >
                    {#if forms.cancel.pending > 0}<Spinner data-icon="inline-start" />{/if}
                    Stop it
                  </AlertDialog.Action>
                </form>
              </AlertDialog.Footer>
            </AlertDialog.Content>
          </AlertDialog.Root>
        {/if}
      </Card.Content>
    </Card.Root>

    <Card.Root class="gap-4 [--card-spacing:--spacing(6)] max-sm:[--card-spacing:--spacing(4)]">
      <Card.Header>
        <Card.Title level={3}>Preview</Card.Title>
        <Card.Description class="text-caption leading-snug">
          As a guest gets it, rendered by the code that sends it. The name and link are stand-ins.
        </Card.Description>
      </Card.Header>
      <Card.Content class="flex flex-col gap-4">
        {#if email}
          <!-- What is on screen, saved or not; never the lamp, which is Send. -->
          <form
            class="flex flex-col items-start gap-2"
            {...forms.test.enhance(async ({ submit }) => {
              const withGift = Boolean(values.templateId);
              if (await submit()) {
                const sample = withGift ? ' Its gift link is a sample and opens nothing.' : '';
                toast.success(`Test sent to ${forms.test.result?.to}.${sample}`);
              }
            })}
          >
            <input {...forms.test.fields.slug.as('hidden', slug)} />
            <input type="hidden" name={fieldName(forms.test, 'channels')} value={values.channels} />
            <input type="hidden" name={fieldName(forms.test, 'subject')} value={values.subject} />
            <input type="hidden" name={fieldName(forms.test, 'body')} value={values.body} />
            <input
              type="hidden"
              name={fieldName(forms.test, 'templateId')}
              value={values.templateId}
            />
            <Button
              type="submit"
              variant="cta-outline"
              size="cta-sm"
              pending={forms.test.pending > 0}
            >
              {#if forms.test.pending > 0}
                <Spinner data-icon="inline-start" />
              {:else}
                <MailIcon data-icon="inline-start" />
              {/if}
              Send me a test
            </Button>
            <p class="text-caption leading-snug text-muted-foreground">
              Emails this to you as it stands, unsaved changes included.
            </p>
            {#if formIssue(forms.test)}
              <Alert.Root variant="destructive">
                <CircleAlertIcon />
                <Alert.Description>{formIssue(forms.test)}</Alert.Description>
              </Alert.Root>
            {/if}
          </form>
        {/if}
        {@render preview(previewed)}
      </Card.Content>
    </Card.Root>
  </div>
</div>
