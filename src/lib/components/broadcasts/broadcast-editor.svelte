<script lang="ts">
  import { enhance } from '$app/forms';
  import { untrack } from 'svelte';
  import { toast } from 'svelte-sonner';
  import { countOf, formatCount } from '$lib/format';
  import { redeemsInStore, type Redemption } from '$lib/redemption';
  import { brandLead, gsm7, septets, sendsEmail, sendsSms, smsTail } from '$lib/sms';
  import { hostOf } from '$lib/utils';
  import { dateTimeLocalInZone, zonedDateFormat } from '$lib/wall-clock';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Spinner } from '$lib/components/ui/spinner';
  import { Textarea } from '$lib/components/ui/textarea';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Card from '$lib/components/ui/card';
  import * as Field from '$lib/components/ui/field';
  import * as NativeSelect from '$lib/components/ui/native-select';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import EmailPreview from '$lib/components/messages/email-preview.svelte';
  import SmsPreview from '$lib/components/messages/sms-preview.svelte';
  import OfferDialog from './offer-dialog.svelte';
  import type { SubmitFunction } from '@sveltejs/kit';
  import type { BroadcastSummary, LibraryOffer } from '$lib/server/broadcasts';

  // The composer: the form, the send panel and the saved email's preview.
  let {
    broadcast,
    templates,
    recipients,
    previewHtml,
    timezone,
    smsBudget,
    restaurantName,
    redemption,
    libraryAction
  }: {
    broadcast: BroadcastSummary;
    templates: LibraryOffer[];
    recipients: number;
    /** The saved broadcast's email, rendered by the send's own code. */
    previewHtml: string;
    /** The restaurant's IANA zone; every wall clock here lives in it. */
    timezone: string;
    /** Septets left for the text, measured on the server. */
    smsBudget: { withoutOffer: number; withOfferFloor: number; byTemplate: Record<string, number> };
    restaurantName: string;
    redemption: Redemption;
    /** Where the "New offer" dialog posts: the offer library's own action. */
    libraryAction: string;
  } = $props();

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

  let editable = $derived(broadcast.status === 'draft' || broadcast.status === 'scheduled');
  let email = $derived(sendsEmail(values.channels));
  let text = $derived(sendsSms(values.channels));
  let selected = $derived(templates.find((t) => t.id === values.templateId));
  // The preview is of the saved campaign, so it says when the form has moved on.
  let unsaved = $derived(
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
          ? `to ${onlineHost}, this offer's own link`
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
  // The server template's parts, with a placeholder link whose length the budget counted.
  let smsPreview = $derived(
    [
      brandLead(restaurantName),
      gsm7(values.smsBody),
      smsTail(values.templateId ? '<link>' : undefined, selected?.promoCode)
    ]
      .filter(Boolean)
      .join(' ')
  );

  // Convenience only; the server refuses a past time regardless.
  let nowLocal = $derived(dateTimeLocalInZone(new Date(), timezone));
  // The picker's value is a wall clock: read as UTC and printed as UTC, it prints as typed.
  const wallClock = zonedDateFormat('UTC', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
  let sendLabel = $derived(
    values.scheduledFor
      ? `Schedule for ${wallClock.format(new Date(`${values.scheduledFor}:00Z`))}`
      : 'Send now'
  );

  let saving = $state(false);
  let starting = $state(false);
  let stopping = $state(false);
  let testing = $state(false);
  let removing = $state(false);
  let sendOpen = $state(false);
  let stopOpen = $state(false);
  let removeOpen = $state(false);

  /** Marks one form pending while it posts, and closes its dialog once it has answered. */
  function posting(pending: (on: boolean) => void, close?: () => void): SubmitFunction {
    return () => {
      pending(true);
      return async ({ update }) => {
        await update({ reset: false });
        pending(false);
        close?.();
      };
    };
  }
</script>

<div class="grid gap-4 lg:grid-cols-[1.5fr_1fr] lg:items-start">
  <Card.Root class="gap-4 [--card-spacing:--spacing(6)]">
    <Card.Header>
      <Card.Title class="text-xl font-bold tracking-tight">Message</Card.Title>
      <Card.Description class="text-[13px] leading-snug">
        {#if editable}
          Written as plain text. Blank lines become paragraphs.
        {:else}
          This campaign has been sent, so its message is now a record of what went out.
        {/if}
      </Card.Description>
    </Card.Header>

    <Card.Content>
      <form method="post" action="?/save" use:enhance={posting((on) => (saving = on))}>
        <Field.FieldGroup>
          <Field.Field>
            <Field.FieldLabel for="name">Name</Field.FieldLabel>
            <Input id="name" name="name" bind:value={values.name} disabled={!editable} required />
            <Field.FieldDescription class="text-[13px] leading-snug"
              >Yours, for finding it later.</Field.FieldDescription
            >
          </Field.Field>

          <Field.Field>
            <Field.FieldLabel for="channels">Send by</Field.FieldLabel>
            <NativeSelect.Root
              id="channels"
              name="channels"
              bind:value={values.channels}
              disabled={!editable}
              class="w-full"
            >
              <NativeSelect.Option value="email">Email</NativeSelect.Option>
              <NativeSelect.Option value="both">Email and text</NativeSelect.Option>
              <NativeSelect.Option value="sms">Text only</NativeSelect.Option>
            </NativeSelect.Root>
            <Field.FieldDescription class="text-[13px] leading-snug">
              Guests hear from you on the channels they agreed to: everyone gets the email, and the
              text goes to those who ticked the box for it.
            </Field.FieldDescription>
          </Field.Field>

          {#if email}
            <Field.Field>
              <Field.FieldLabel for="subject">Subject</Field.FieldLabel>
              <Input
                id="subject"
                name="subject"
                bind:value={values.subject}
                disabled={!editable}
                required
              />
            </Field.Field>

            <Field.Field>
              <Field.FieldLabel for="body">Email</Field.FieldLabel>
              <Textarea
                id="body"
                name="body"
                rows={10}
                bind:value={values.body}
                disabled={!editable}
                required
              />
              <Field.FieldDescription class="text-[13px] leading-snug">
                Guests see their first name above this. Don't add a sign-off with an unsubscribe
                link. One is added for you.
              </Field.FieldDescription>
            </Field.Field>
          {:else}
            <!-- Carried, so switching back to email keeps what was written. -->
            <input type="hidden" name="subject" value={values.subject} />
            <input type="hidden" name="body" value={values.body} />
          {/if}

          {#if text}
            <Field.Field data-invalid={smsOver ? true : undefined}>
              <Field.FieldLabel for="smsBody">Text message</Field.FieldLabel>
              <Textarea
                id="smsBody"
                name="smsBody"
                rows={3}
                bind:value={values.smsBody}
                disabled={!editable}
                required
                aria-invalid={smsOver ? true : undefined}
              />
              <Field.FieldDescription class="text-[13px] leading-snug">
                {#if smsOver}
                  <span class="flex items-center gap-1.5 font-medium text-destructive">
                    <CircleAlertIcon class="size-3.5 shrink-0" />
                    {smsUsed}/{smsRoom} characters. Trim it to fit one message.
                  </span>
                {:else}
                  <span class="tabular-nums">{smsUsed}/{smsRoom} characters.</span>
                {/if}
                Your name, the {values.templateId
                  ? `${linkWord}${selected?.promoCode ? ', the code' : ''} `
                  : ''}and "Reply STOP to opt out" are added for you, and take the rest of the one
                message a text can be.
              </Field.FieldDescription>
              {#if values.smsBody}
                <!-- No segment count: the link here is a placeholder. -->
                <div class="pt-1">
                  <SmsPreview {restaurantName} body={smsPreview} />
                </div>
              {/if}
            </Field.Field>
          {:else}
            <input type="hidden" name="smsBody" value={values.smsBody} />
          {/if}

          <Field.Field>
            <Field.FieldLabel for="templateId">Offer</Field.FieldLabel>
            <NativeSelect.Root
              id="templateId"
              name="templateId"
              bind:value={values.templateId}
              disabled={!editable}
              class="w-full"
            >
              <NativeSelect.Option value="">No offer, just a message</NativeSelect.Option>
              {#each templates as t (t.id)}
                <NativeSelect.Option value={t.id}>{t.name} · {t.description}</NativeSelect.Option>
              {/each}
            </NativeSelect.Root>
            <Field.FieldDescription class="text-[13px] leading-snug">
              With an offer, every guest gets their own tracked link {linkOpens}{selected?.promoCode
                ? ` and the code ${selected.promoCode}`
                : ''}. Without one, this is an announcement.
            </Field.FieldDescription>
          </Field.Field>

          {#if editable}
            <!-- Wrapped: a vertical `Field` stretches every direct child. -->
            <div class="flex flex-wrap gap-2.5">
              <Button type="submit" variant="cta-charcoal" size="cta-sm" disabled={saving}>
                {#if saving}<Spinner data-icon="inline-start" />{/if}
                Save draft
              </Button>
              <OfferDialog
                action={libraryAction}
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
                  <Button {...props} type="button" variant="cta-outline" size="cta-sm">
                    New offer
                  </Button>
                {/snippet}
              </OfferDialog>
            </div>
          {/if}
        </Field.FieldGroup>
      </form>
    </Card.Content>
  </Card.Root>

  <!-- top-24 clears the fixed site header. -->
  <div class="flex flex-col gap-4 lg:sticky lg:top-24">
    <Card.Root class="gap-4 [--card-spacing:--spacing(6)]">
      <Card.Header>
        <Card.Title class="text-xl font-bold tracking-tight">Send</Card.Title>
        <Card.Description class="text-[13px] leading-snug">
          {#if broadcast.status === 'sent'}
            <span class="font-bold text-foreground tabular-nums">
              {countOf(broadcast.progress.sent, 'guest')}
            </span> reached
          {:else}
            <span class="font-bold text-foreground tabular-nums">
              {countOf(recipients, 'guest')}
            </span> on your list right now
          {/if}
        </Card.Description>
      </Card.Header>

      <Card.Content class="flex flex-col gap-4">
        {#if editable}
          <Field.Field>
            <Field.FieldLabel for="scheduledFor">Send at</Field.FieldLabel>
            <!-- Posted hidden by the confirmation's own form; `form` ties its `min`
               to that form, so a past time is refused before it submits. -->
            <Input
              id="scheduledFor"
              type="datetime-local"
              min={nowLocal}
              bind:value={values.scheduledFor}
              form="start-form"
            />
            <Field.FieldDescription class="text-[13px] leading-snug">
              Leave blank to send now. Times are in the restaurant's timezone ({timezone}).
            </Field.FieldDescription>
          </Field.Field>

          <AlertDialog.Root bind:open={sendOpen}>
            <AlertDialog.Trigger>
              {#snippet child({ props })}
                <!-- The one lit control on this page. -->
                <Button
                  {...props}
                  variant="cta"
                  size="cta"
                  class="w-full"
                  disabled={recipients === 0}
                >
                  {sendLabel}
                  <ArrowRightIcon data-icon="inline-end" />
                </Button>
              {/snippet}
            </AlertDialog.Trigger>
            <AlertDialog.Content>
              <AlertDialog.Header>
                <AlertDialog.Title>Send to {countOf(recipients, 'guest')}?</AlertDialog.Title>
                <AlertDialog.Description>
                  This cannot be undone once it starts. You can stop it partway, but anyone already
                  reached stays reached.
                  {#if text}
                    Texts cost money to send, and a guest who replies STOP stops hearing from every
                    restaurant on our number.
                  {/if}
                  {#if email}
                    Send yourself a test first if you haven't.
                  {/if}
                </AlertDialog.Description>
              </AlertDialog.Header>
              <AlertDialog.Footer>
                <AlertDialog.Cancel variant="cta-outline" size="cta-sm">Cancel</AlertDialog.Cancel>
                <form
                  id="start-form"
                  method="post"
                  action="?/start"
                  use:enhance={posting(
                    (on) => (starting = on),
                    () => (sendOpen = false)
                  )}
                >
                  <input type="hidden" name="scheduledFor" value={values.scheduledFor} />
                  <AlertDialog.Action type="submit" variant="cta" size="cta-sm" disabled={starting}>
                    {#if starting}<Spinner data-icon="inline-start" />{/if}
                    {values.scheduledFor ? 'Schedule it' : 'Send it'}
                  </AlertDialog.Action>
                </form>
              </AlertDialog.Footer>
            </AlertDialog.Content>
          </AlertDialog.Root>
        {/if}

        {#if broadcast.status === 'sending'}
          <AlertDialog.Root bind:open={stopOpen}>
            <AlertDialog.Trigger>
              {#snippet child({ props })}
                <Button {...props} variant="cta-outline" size="cta-sm" class="w-full">
                  Stop sending
                </Button>
              {/snippet}
            </AlertDialog.Trigger>
            <AlertDialog.Content>
              <AlertDialog.Header>
                <AlertDialog.Title>Stop this campaign?</AlertDialog.Title>
                <AlertDialog.Description>
                  Nobody else will be reached. The
                  {formatCount(broadcast.progress.sent)} already sent cannot be recalled.
                </AlertDialog.Description>
              </AlertDialog.Header>
              <AlertDialog.Footer>
                <AlertDialog.Cancel variant="cta-outline" size="cta-sm"
                  >Keep sending</AlertDialog.Cancel
                >
                <form
                  method="post"
                  action="?/cancel"
                  use:enhance={posting(
                    (on) => (stopping = on),
                    () => (stopOpen = false)
                  )}
                >
                  <AlertDialog.Action
                    type="submit"
                    variant="destructive"
                    size="cta-sm"
                    class="font-bold"
                    disabled={stopping}
                  >
                    {#if stopping}<Spinner data-icon="inline-start" />{/if}
                    Stop it
                  </AlertDialog.Action>
                </form>
              </AlertDialog.Footer>
            </AlertDialog.Content>
          </AlertDialog.Root>
        {/if}

        {#if broadcast.status === 'sent'}
          <p class="text-[15px] leading-snug text-muted-foreground">
            To send again, make a new one-time campaign, so each send keeps its own numbers.
          </p>
        {/if}
      </Card.Content>
    </Card.Root>

    <!-- The test is the email alone: a text test would spend money per click. -->
    {#if email && editable && broadcast.id}
      <Card.Root class="gap-4 [--card-spacing:--spacing(6)]">
        <Card.Header>
          <Card.Title class="text-xl font-bold tracking-tight">Send a test</Card.Title>
          <Card.Description class="text-[13px] leading-snug">
            {#if text}
              Emails the email half, as last saved, to one address, with a sample link. The text is
              shown in the preview under its field. Not recorded.
            {:else}
              The email as last saved, with a sample link, to one address. Not recorded.
            {/if}
          </Card.Description>
        </Card.Header>
        <Card.Content>
          <form method="post" action="?/test" use:enhance={posting((on) => (testing = on))}>
            <Field.FieldGroup>
              <Field.Field>
                <Field.FieldLabel for="to">Address</Field.FieldLabel>
                <Input id="to" name="to" type="email" placeholder="you@example.com" required />
              </Field.Field>
              <div>
                <Button type="submit" variant="cta-outline" size="cta-sm" disabled={testing}>
                  {#if testing}<Spinner data-icon="inline-start" />{/if}
                  Send test
                </Button>
              </div>
            </Field.FieldGroup>
          </form>
        </Card.Content>
      </Card.Root>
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
            <form
              method="post"
              action="?/remove"
              use:enhance={posting(
                (on) => (removing = on),
                () => (removeOpen = false)
              )}
            >
              <AlertDialog.Action
                type="submit"
                variant="destructive"
                size="cta-sm"
                class="font-bold"
                disabled={removing}
              >
                {#if removing}<Spinner data-icon="inline-start" />{/if}
                Delete it
              </AlertDialog.Action>
            </form>
          </AlertDialog.Footer>
        </AlertDialog.Content>
      </AlertDialog.Root>
    {/if}
  </div>
</div>

{#if email && broadcast.id}
  <Card.Root class="mt-4 gap-4 [--card-spacing:--spacing(6)]">
    <Card.Header>
      <Card.Title class="text-xl font-bold tracking-tight">Email preview</Card.Title>
      <Card.Description class="text-[13px] leading-snug">
        {#if unsaved}
          As last saved. Save the draft to see your changes here.
        {:else}
          Exactly what a guest receives, from the same code that sends it.
        {/if}
      </Card.Description>
    </Card.Header>
    <Card.Content>
      <div
        class="flex flex-col gap-2 rounded-xl bg-background p-4 text-[13px] text-muted-foreground"
      >
        <p><span class="font-bold text-foreground">From</span> {restaurantName}</p>
        <p>
          <span class="font-bold text-foreground">Subject</span>
          {saved.subject || 'No subject yet'}
        </p>
        <EmailPreview
          subject={saved.subject}
          html={previewHtml}
          class="mt-1 h-130 rounded-xl border"
        />
      </div>
    </Card.Content>
  </Card.Root>
{/if}
