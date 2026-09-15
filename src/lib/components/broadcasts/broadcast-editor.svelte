<script lang="ts">
  import { untrack } from 'svelte';
  import { applyAction, enhance } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import { toast } from 'svelte-sonner';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Spinner } from '$lib/components/ui/spinner';
  import { Textarea } from '$lib/components/ui/textarea';
  import * as Alert from '$lib/components/ui/alert';
  import * as AlertDialog from '$lib/components/ui/alert-dialog';
  import * as Card from '$lib/components/ui/card';
  import * as Dialog from '$lib/components/ui/dialog';
  import * as Field from '$lib/components/ui/field';
  import * as NativeSelect from '$lib/components/ui/native-select';
  import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import MailIcon from '@lucide/svelte/icons/mail';
  import SendIcon from '@lucide/svelte/icons/send';
  import BroadcastStatus from './broadcast-status.svelte';
  import EmailPreview from '$lib/components/messages/email-preview.svelte';
  import SmsPreview from '$lib/components/messages/sms-preview.svelte';
  import { dateTimeLocalInZone } from '$lib/wall-clock';
  import {
    brandLead,
    gsm7,
    septets,
    sendsEmail as sendsEmailOn,
    sendsSms as sendsSmsOn,
    STOP_NOTICE
  } from '$lib/sms';
  import type { ActionResult } from '@sveltejs/kit';
  import type { BroadcastSummary } from '$lib/server/broadcasts';

  interface Template {
    id: string;
    name: string;
    description: string;
    promoCode: string | null;
    /** This offer's own online destination; null means the restaurant's ordering page. */
    orderingUrl: string | null;
  }

  let {
    broadcast,
    templates,
    recipients,
    basePath,
    previewHtml,
    timezone,
    smsBudget,
    restaurantName,
    redemption,
    form
  }: {
    broadcast: BroadcastSummary;
    templates: Template[];
    recipients: number;
    basePath: string;
    previewHtml: string;
    /** The restaurant's IANA zone — every wall clock in this form lives in it. */
    timezone: string;
    /**
     * `restaurant.redemption`, as the column's string. The offer link is the
     * same URL whatever the mode; what it opens is not, and the copy under the
     * offer picker has to say which.
     */
    redemption: string;
    /**
     * Septets left for the text: without an offer, and per template when one is
     * attached — templates' promo codes differ in length, so each has its own
     * figure. Measured on the server against this deployment's origin, so the
     * counter below is the send's own arithmetic rather than an approximation
     * of it. `withOfferFloor` is the worst-case with-offer figure, for a
     * selected template the map has no entry for.
     */
    smsBudget: { withoutOffer: number; withOfferFloor: number; byTemplate: Record<string, number> };
    restaurantName: string;
    form: Record<string, unknown> | null;
  } = $props();

  // What the offer link is, in the owner's own terms: a straight ordering
  // link for an online restaurant, a gift page with a door per mode otherwise.
  let inStore = $derived(redemption === 'in-store' || redemption === 'both');
  let linkWord = $derived(inStore ? 'gift link' : 'ordering link');
  // Where the online door lands for the picked offer: its own link when it
  // has one, the restaurant's ordering site otherwise.
  let onlineHost = $derived.by(() => {
    const url = selectedTemplate?.orderingUrl;
    if (!url) return null;
    try {
      return new URL(url).host;
    } catch {
      return url;
    }
  });
  let linkOpens = $derived(
    redemption === 'both'
      ? `to their gift — order online${onlineHost ? ` at ${onlineHost}` : ''}, or redeem in store in front of your staff`
      : redemption === 'in-store'
        ? 'to their gift, redeemed in store in front of your staff'
        : onlineHost
          ? `to ${onlineHost}, this offer's own link`
          : 'to your ordering site'
  );

  const num = new Intl.NumberFormat('en-US');

  // Floor for the schedule picker, on the restaurant's clock like the input
  // itself. Convenience only — the server rejects a past time regardless,
  // since nothing stops a crafted post.
  let nowLocal = $derived(dateTimeLocalInZone(new Date(), timezone));

  /**
   * What the send button says, from what the "Send at" field holds. The
   * field's value is a wall-clock time in the restaurant's zone, so it is
   * parsed field by field rather than through `new Date(string)`, which would
   * read it in the browser's zone and could shift the day.
   */
  const whenFormat = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
  let scheduledLabel = $derived.by(() => {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(values.scheduledFor ?? '');
    if (!m) return 'Send now';
    const [, y, mo, d, h, mi] = m.map(Number);
    return `Schedule for ${whenFormat.format(new Date(y, mo - 1, d, h, mi))}`;
  });

  let submitting = $state(false);
  let sendOpen = $state(false);
  let stopOpen = $state(false);

  // The inline "new offer" dialog keeps its whole lifecycle out of the save
  // form's hands: its own submitting flag, and its errors held here rather
  // than in `form`, so a failed create never raises the page-level alert.
  let offerOpen = $state(false);
  let offerSubmitting = $state(false);
  let offerError = $state<string | null>(null);

  // Seeded once and then owned by the form, so a re-render can't clobber what
  // is being typed. `untrack` is what the restaurant edit page does for the
  // same reason.
  let values = $state(
    untrack(() => ({
      name: broadcast.name,
      channels: broadcast.channels,
      smsBody: broadcast.smsBody,
      subject: broadcast.subject,
      body: broadcast.body,
      templateId: broadcast.templateId ?? '',
      // Rendered on the restaurant's clock — the exact inverse of how the
      // server parsed it, so a saved value reloads as the string picked.
      scheduledFor: broadcast.scheduledFor
        ? dateTimeLocalInZone(new Date(broadcast.scheduledFor), timezone)
        : ''
    }))
  );

  let message = $derived(form && 'message' in form ? (form.message as string) : null);
  let saved = $derived(Boolean(form && 'saved' in form));
  let started = $derived(form && 'started' in form ? form : null);
  let tested = $derived(form && 'tested' in form ? form : null);

  let editable = $derived(broadcast.status === 'draft' || broadcast.status === 'scheduled');
  let live = $derived(broadcast.status === 'sending');

  // The same predicates the sends read, imported from the shared module — a
  // private spelling of 'both' here is how a future channel value updates the
  // server and silently not this form.
  let sendsEmail = $derived(sendsEmailOn(values.channels));
  let sendsText = $derived(sendsSmsOn(values.channels));

  // The same `gsm7`/`septets` the send uses, imported from the shared module —
  // a second implementation here is how a composer promises one message and the
  // bill says two.
  // The *selected* template's budget, not a shared with-offer figure: switching
  // templates re-derives the room, because a longer promo code costs the body.
  // A template the map has no entry for falls back to the worst-case with-offer
  // floor, never the code-less budget — over-promising here is exactly the
  // two-segment bill the shared arithmetic exists to prevent.
  let smsRoom = $derived(
    values.templateId
      ? (smsBudget.byTemplate[values.templateId] ?? smsBudget.withOfferFloor)
      : smsBudget.withoutOffer
  );
  let smsUsed = $derived(septets(gsm7(values.smsBody)));
  let smsOver = $derived(smsUsed > smsRoom);

  let selectedTemplate = $derived(templates.find((t) => t.id === values.templateId));

  // What the guest's phone actually shows, assembled here from the same parts
  // the template assembles server-side — `brandLead` included, so a long or
  // curly-quoted restaurant name is clamped and folded here exactly as the
  // send will clamp and fold it. The promo code is the selected template's
  // real one; the link is a placeholder — each guest's is their own — and its
  // *length* is what the budget above already accounted for.
  let smsPreview = $derived(
    [
      brandLead(restaurantName),
      gsm7(values.smsBody),
      values.templateId
        ? [selectedTemplate?.promoCode ? `Code: ${selectedTemplate.promoCode}` : '', '<link>']
            .filter(Boolean)
            .join(' ')
        : '',
      STOP_NOTICE
    ]
      .filter(Boolean)
      .join(' ')
  );

  function track() {
    submitting = true;
    return async ({
      result,
      update
    }: {
      result: { type: string };
      update: (opts?: { reset?: boolean }) => Promise<void>;
    }) => {
      submitting = false;
      sendOpen = false;
      stopOpen = false;
      await update({ reset: false });
    };
  }

  // Deliberately never calls `update()`: applyAction would replace the `form`
  // prop, clearing whatever page-level alert is showing. Success refreshes the
  // page data instead, and only then selects the new offer — a native select
  // bound to a value with no matching option yet renders blank.
  function trackNewOffer() {
    offerSubmitting = true;
    offerError = null;
    return async ({ result }: { result: ActionResult }) => {
      offerSubmitting = false;
      if (result.type === 'success' && typeof result.data?.templateId === 'string') {
        offerOpen = false;
        await invalidateAll();
        values.templateId = result.data.templateId;
        toast.success('Offer added and attached — save to keep it.');
      } else if (result.type === 'failure') {
        offerError = (result.data?.message as string | undefined) ?? 'Something went wrong.';
      } else if (result.type === 'redirect') {
        // A signed-out session answers with a redirect to the login page —
        // follow it rather than reporting it as an error.
        await applyAction(result);
      } else {
        offerError = 'Something went wrong.';
      }
    };
  }
</script>

<!-- The same container every other campaigns page sits in: `max-w-5xl` *with*
     its `px-4`. Without the padding this one page ran sixteen pixels wider than
     its siblings on each side. -->
<div class="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4">
  <div class="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
    <div class="flex flex-col gap-2">
      <a
        href={basePath}
        class="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeftIcon class="size-4" />
        All campaigns
      </a>
      <!-- `h2` for the reason `automation-detail` gives: both layouts that
           render this composer already carry the page's `h1`. -->
      <h2 class="font-display text-2xl font-semibold tracking-tight sm:text-3xl">
        {broadcast.name || 'New one-time campaign'}
      </h2>
    </div>
    <BroadcastStatus {broadcast} showCounts pace />
  </div>

  {#if message}
    <Alert.Root variant="destructive">
      <CircleAlertIcon />
      <Alert.Description>{message}</Alert.Description>
    </Alert.Root>
  {:else if started}
    <Alert.Root>
      <CircleCheckIcon />
      <Alert.Description>
        {#if started.scheduled}
          Scheduled. Nothing goes out until then, and you can still stop it.
        {:else}
          On its way — the first emails go out within a minute. You can close this page.
        {/if}
      </Alert.Description>
    </Alert.Root>
  {:else if tested}
    <Alert.Root>
      <CircleCheckIcon />
      <Alert.Description
        >Test sent to {tested.to}. Check how it looks before sending.</Alert.Description
      >
    </Alert.Root>
  {:else if saved}
    <Alert.Root>
      <CircleCheckIcon />
      <Alert.Description>Saved.</Alert.Description>
    </Alert.Root>
  {/if}

  <!--
    The send rail sticks. Composing a message is scrolling work — the body
    box alone is ten rows — and the recipient count, the schedule and the
    button that spends money all used to scroll away from the text they
    apply to, so the last thing an owner saw before pressing send was
    whatever happened to be beside it.
  -->
  <div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
    <Card.Root>
      <Card.Header>
        <Card.Title class="font-display text-lg font-semibold tracking-tight">Message</Card.Title>
        <Card.Description>
          {#if editable}
            Written as plain text — blank lines become paragraphs.
          {:else}
            This campaign has been sent, so its message is now a record of what went out.
          {/if}
        </Card.Description>
      </Card.Header>
      <Card.Content>
        <form method="post" action="?/save" use:enhance={track}>
          <Field.FieldGroup>
            <Field.Field>
              <Field.FieldLabel for="name">Name</Field.FieldLabel>
              <Input id="name" name="name" bind:value={values.name} disabled={!editable} required />
              <Field.FieldDescription>Yours, for finding it later.</Field.FieldDescription>
            </Field.Field>

            <Field.Field>
              <Field.FieldLabel for="channels">Send by</Field.FieldLabel>
              <NativeSelect.Root
                id="channels"
                name="channels"
                bind:value={values.channels}
                disabled={!editable}
              >
                <NativeSelect.Option value="email">Email</NativeSelect.Option>
                <NativeSelect.Option value="both">Email and text</NativeSelect.Option>
                <NativeSelect.Option value="sms">Text only</NativeSelect.Option>
              </NativeSelect.Root>
              <Field.FieldDescription>
                Guests hear from you on the channels they agreed to — everyone gets the email, and
                the text goes to those who ticked the box for it.
              </Field.FieldDescription>
            </Field.Field>

            {#if sendsEmail}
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
                <Field.FieldLabel for="body">Message</Field.FieldLabel>
                <Textarea
                  id="body"
                  name="body"
                  rows={10}
                  bind:value={values.body}
                  disabled={!editable}
                  required
                />
                <Field.FieldDescription>
                  Guests see their first name above this. Don't add a sign-off with an unsubscribe
                  link — one is added for you.
                </Field.FieldDescription>
              </Field.Field>
            {:else}
              <!-- Carried, not dropped: switching back to email must not lose
                   copy that is already written. -->
              <input type="hidden" name="subject" value={values.subject} />
              <input type="hidden" name="body" value={values.body} />
            {/if}

            {#if sendsText}
              <Field.Field>
                <Field.FieldLabel for="smsBody">Text message</Field.FieldLabel>
                <Textarea
                  id="smsBody"
                  name="smsBody"
                  rows={3}
                  bind:value={values.smsBody}
                  disabled={!editable}
                  required
                />
                <Field.FieldDescription>
                  <span class:text-destructive={smsOver}>
                    {smsUsed}/{smsRoom} characters
                  </span>
                  — your name, the {values.templateId
                    ? `${linkWord}${selectedTemplate?.promoCode ? ', the code' : ''} `
                    : ''}and "Reply STOP to opt out" are added for you, and take the rest of the one
                  message a text can be.
                </Field.FieldDescription>
                {#if values.smsBody}
                  <!-- The same phone mock the automation pages and the demo
                       render, so an owner is shown one idea of what a text
                       looks like rather than three. No segment count: the
                       assembled string here carries a placeholder link, so a
                       count taken from it would be a count of a message
                       nobody receives — the budget under the field above is
                       the send's own arithmetic. -->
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
              >
                <NativeSelect.Option value="">No offer — just a message</NativeSelect.Option>
                {#each templates as t (t.id)}
                  <NativeSelect.Option value={t.id}>{t.name} — {t.description}</NativeSelect.Option>
                {/each}
              </NativeSelect.Root>
              <Field.FieldDescription>
                With an offer, every guest gets their own tracked link {linkOpens}{selectedTemplate?.promoCode
                  ? ` and the code ${selectedTemplate.promoCode}`
                  : ''}. Without one, this is an announcement.
              </Field.FieldDescription>

              <!-- Wrapped: a vertical `Field` puts `w-full` on every direct
                   child, which stretched this small secondary action across the
                   whole column. -->
              {#if editable}
                <div>
                <Dialog.Root
                  bind:open={offerOpen}
                  onOpenChange={(open) => {
                    if (open) offerError = null;
                  }}
                >
                  <Dialog.Trigger>
                    {#snippet child({ props })}
                      <!-- type="button": this trigger sits inside the save
                           form, and a bare <button> in there submits it. -->
                      <Button {...props} type="button" variant="outline" size="sm" class="w-fit">
                        New offer
                      </Button>
                    {/snippet}
                  </Dialog.Trigger>
                  <!--
                    The form lives inside the dialog's own content —
                    `Dialog.Content` is portalled to the end of the document,
                    so it is not nested in the save form that surrounds the
                    trigger.
                  -->
                  <Dialog.Content>
                    <Dialog.Header>
                      <Dialog.Title>New offer</Dialog.Title>
                      <Dialog.Description>
                        Goes into your offer library too, so any one-time campaign can attach it.
                      </Dialog.Description>
                    </Dialog.Header>
                    <form method="post" action="?/addTemplate" use:enhance={trackNewOffer}>
                      <Field.FieldGroup>
                        {#if offerError}
                          <Alert.Root variant="destructive">
                            <CircleAlertIcon />
                            <Alert.Description>{offerError}</Alert.Description>
                          </Alert.Root>
                        {/if}
                        <div class="grid gap-4 sm:grid-cols-2">
                          <Field.Field>
                            <Field.FieldLabel for="newTemplateName">Name</Field.FieldLabel>
                            <Input
                              id="newTemplateName"
                              name="templateName"
                              placeholder="Slow Tuesday"
                              required
                            />
                            <Field.FieldDescription>
                              Your label, never shown to guests.
                            </Field.FieldDescription>
                          </Field.Field>
                          <Field.Field>
                            <Field.FieldLabel for="newTemplatePromoCode"
                              >Promo code</Field.FieldLabel
                            >
                            <Input
                              id="newTemplatePromoCode"
                              name="templatePromoCode"
                              maxlength={16}
                              placeholder="BOGOPIZZA"
                              class="uppercase"
                            />
                            <Field.FieldDescription>
                              Optional — the code guests enter at your ordering checkout.
                            </Field.FieldDescription>
                          </Field.Field>
                        </div>
                        <Field.Field>
                          <Field.FieldLabel for="newTemplateDescription">Offer</Field.FieldLabel>
                          <Textarea
                            id="newTemplateDescription"
                            name="templateDescription"
                            rows={2}
                            placeholder="A free starter on your next visit"
                            required
                          />
                          <Field.FieldDescription>
                            Shown to guests exactly as written.
                          </Field.FieldDescription>
                        </Field.Field>
                      </Field.FieldGroup>
                      <Dialog.Footer class="mt-6">
                        <Dialog.Close>
                          {#snippet child({ props })}
                            <Button {...props} type="button" variant="outline">Cancel</Button>
                          {/snippet}
                        </Dialog.Close>
                        <Button type="submit" disabled={offerSubmitting}>
                          {#if offerSubmitting}<Spinner />{/if}
                          Add offer
                        </Button>
                      </Dialog.Footer>
                    </form>
                  </Dialog.Content>
                </Dialog.Root>
                </div>
              {/if}
            </Field.Field>

            <!-- Secondary, deliberately: Send is the one primary on this page,
                 and two amber buttons made saving a draft look as weighty as
                 spending money. -->
            {#if editable}
              <Button type="submit" variant="outline" disabled={submitting} class="w-fit">
                {#if submitting}<Spinner />{/if}
                Save draft
              </Button>
            {/if}
          </Field.FieldGroup>
        </form>
      </Card.Content>
    </Card.Root>

    <div class="flex flex-col gap-6 lg:sticky lg:top-6">
      <Card.Root>
        <Card.Header>
          <Card.Title class="font-display text-base font-semibold tracking-tight">Send</Card.Title>
        </Card.Header>
        <Card.Content class="flex flex-col gap-4">
          <!-- The figure an owner needs from this card changes with the state.
               Before sending it is the audience, the one number weighed before
               pressing the button under it; afterwards it is who was actually
               reached — the list size of today says nothing about a send that
               already happened. -->
          {#if broadcast.status === 'sent'}
            <div class="flex items-baseline gap-2">
              <span class="font-display text-3xl font-semibold tracking-tight tabular-nums">
                {num.format(broadcast.progress.sent)}
              </span>
              <span class="text-sm text-muted-foreground">
                guest{broadcast.progress.sent === 1 ? '' : 's'} reached
              </span>
            </div>
          {:else}
            <div class="flex items-baseline gap-2">
              <span class="font-display text-3xl font-semibold tracking-tight tabular-nums">
                {num.format(recipients)}
              </span>
              <span class="text-sm text-muted-foreground">
                guest{recipients === 1 ? '' : 's'} on your list right now
              </span>
            </div>
          {/if}
          {#if editable}
            <Field.Field>
              <Field.FieldLabel for="scheduledFor">Send at</Field.FieldLabel>
              <Input
                id="scheduledFor"
                name="scheduledFor"
                type="datetime-local"
                min={nowLocal}
                bind:value={values.scheduledFor}
                form="start-form"
              />
              <Field.FieldDescription>
                Leave blank to send now. Times are in the restaurant's timezone ({timezone}).
              </Field.FieldDescription>
            </Field.Field>

            <AlertDialog.Root bind:open={sendOpen}>
              <AlertDialog.Trigger>
                {#snippet child({ props })}
                  <!-- Named by what the field above it holds: a filled "Send
                       now" beside a blank "Send at" read as the form's submit,
                       and "Schedule" alone did not say for when. -->
                  <Button {...props} class="w-full" disabled={recipients === 0}>
                    <SendIcon />
                    {scheduledLabel}
                  </Button>
                {/snippet}
              </AlertDialog.Trigger>
              <AlertDialog.Content>
                <AlertDialog.Header>
                  <AlertDialog.Title>
                    Send to {num.format(recipients)} guest{recipients === 1 ? '' : 's'}?
                  </AlertDialog.Title>
                  <AlertDialog.Description>
                    This cannot be undone once it starts. You can stop it partway, but anyone
                    already reached stays reached.
                    {#if sendsText}
                      Texts cost money to send, and a guest who replies STOP stops hearing from
                      every restaurant on our number.
                    {/if}
                    {#if sendsEmail}
                      Send yourself a test first if you haven't.
                    {/if}
                  </AlertDialog.Description>
                </AlertDialog.Header>
                <AlertDialog.Footer>
                  <AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
                  <form id="start-form" method="post" action="?/start" use:enhance={track}>
                    <input type="hidden" name="scheduledFor" value={values.scheduledFor} />
                    <AlertDialog.Action type="submit" disabled={submitting}>
                      {#if submitting}<Spinner />{/if}
                      {values.scheduledFor ? 'Schedule it' : 'Send it'}
                    </AlertDialog.Action>
                  </form>
                </AlertDialog.Footer>
              </AlertDialog.Content>
            </AlertDialog.Root>
          {/if}

          {#if live}
            <AlertDialog.Root bind:open={stopOpen}>
              <AlertDialog.Trigger>
                {#snippet child({ props })}
                  <Button {...props} variant="outline" class="w-full">Stop sending</Button>
                {/snippet}
              </AlertDialog.Trigger>
              <AlertDialog.Content>
                <AlertDialog.Header>
                  <AlertDialog.Title>Stop this campaign?</AlertDialog.Title>
                  <AlertDialog.Description>
                    Nobody else will be reached. The
                    {num.format(broadcast.progress.sent)} already sent cannot be recalled.
                  </AlertDialog.Description>
                </AlertDialog.Header>
                <AlertDialog.Footer>
                  <AlertDialog.Cancel>Keep sending</AlertDialog.Cancel>
                  <form method="post" action="?/cancel" use:enhance={track}>
                    <AlertDialog.Action type="submit">Stop it</AlertDialog.Action>
                  </form>
                </AlertDialog.Footer>
              </AlertDialog.Content>
            </AlertDialog.Root>
          {/if}

          {#if broadcast.status === 'sent'}
            <p class="text-sm text-muted-foreground">
              To send again, make a new one-time campaign, so each send keeps its own numbers.
            </p>
          {/if}
        </Card.Content>
      </Card.Root>

      <!-- The test send is the *email*, so the card only exists while the
           broadcast has one. A text-only broadcast would otherwise offer a
           test built from the hidden, possibly empty subject and body — a
           message unrelated to anything that will actually go out. A real SMS
           test is deliberately not offered: it spends money per click, and
           the text preview beside the composer shows the assembled message
           already. Only while the message can still change: a test of a
           campaign that has gone out tests nothing. -->
      {#if sendsEmail && editable}
        <Card.Root>
          <Card.Header>
            <Card.Title class="font-display text-base font-semibold tracking-tight"
              >Send a test</Card.Title
            >
            <Card.Description>
              {#if sendsText}
                Emails the email half to one address, with a sample link. The text is shown in the
                preview under its field. Not recorded.
              {:else}
                Goes to one address, with a sample link. Not recorded.
              {/if}
            </Card.Description>
          </Card.Header>
          <Card.Content>
            <form method="post" action="?/test" use:enhance={track}>
              <Field.FieldGroup>
                <Field.Field>
                  <Field.FieldLabel for="to">Address</Field.FieldLabel>
                  <Input id="to" name="to" type="email" placeholder="you@example.com" required />
                </Field.Field>
                <Button
                  type="submit"
                  variant="outline"
                  size="sm"
                  disabled={submitting}
                  class="w-fit"
                >
                  {#if submitting}<Spinner />{/if}
                  Send test
                </Button>
              </Field.FieldGroup>
            </form>
          </Card.Content>
        </Card.Root>
      {/if}

      {#if broadcast.status === 'draft'}
        <form method="post" action="?/remove" use:enhance={track}>
          <Button type="submit" variant="ghost" size="sm">Delete this draft</Button>
        </form>
      {/if}
    </div>
  </div>

  {#if sendsEmail}
    <Card.Root>
      <Card.Header>
        <Card.Title class="font-display text-base font-semibold tracking-tight">
          Email preview
        </Card.Title>
        <Card.Description>
          Exactly what a guest receives, from the same code that sends it.
        </Card.Description>
      </Card.Header>
      <Card.Content class="flex flex-col gap-3">
        <!-- The header line an inbox would show above the message. The
             subject was a badge in the card header before, which put the
             one line a guest reads first furthest from the thing it
             belongs to. -->
        <div
          class="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-t-xl border border-b-0 bg-muted/50 px-4 py-3"
        >
          <span class="flex items-center gap-1.5 text-xs text-muted-foreground">
            <MailIcon class="size-3.5" />
            {restaurantName}
          </span>
          <span class="min-w-0 flex-1 truncate text-sm font-medium">
            {broadcast.subject || 'No subject yet'}
          </span>
        </div>
        <!-- The shared preview pane: srcdoc + sandbox="", so the composed
             body cannot run anything or reach back into the page. One
             component with /demo/messages and the automation pages. -->
        <EmailPreview
          subject={broadcast.subject}
          html={previewHtml}
          class="-mt-3 h-130 rounded-t-none"
        />
      </Card.Content>
    </Card.Root>
  {/if}
</div>
