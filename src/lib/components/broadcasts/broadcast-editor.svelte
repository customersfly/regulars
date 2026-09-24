<script lang="ts">
  import { redeemsInStore, type Redemption } from '$lib/redemption';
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
  import * as Dialog from '$lib/components/ui/dialog';
  import * as Field from '$lib/components/ui/field';
  import * as NativeSelect from '$lib/components/ui/native-select';
  import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import BroadcastStatus from './broadcast-status.svelte';
  import EmailPreview from '$lib/components/messages/email-preview.svelte';
  import SmsPreview from '$lib/components/messages/sms-preview.svelte';
  import {
    CARD,
    CARD_TITLE,
    CHARCOAL_BTN,
    DIALOG,
    DIALOG_FOOT,
    DIALOG_HEAD,
    DIALOG_TEXT,
    DIALOG_TITLE,
    HINT,
    INPUT,
    LABEL,
    OUTLINE_BTN,
    SELECT,
    TEXTAREA
  } from './lamp';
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
    /** The restaurant's IANA zone; every wall clock in this form lives in it. */
    timezone: string;
    /** The restaurant's doors: how the link is described. */
    redemption: Redemption;
    /**
     * Septets left for the text, measured on the server: without an offer, per
     * template when one is attached, and `withOfferFloor` for a template the map
     * has no entry for.
     */
    smsBudget: { withoutOffer: number; withOfferFloor: number; byTemplate: Record<string, number> };
    restaurantName: string;
    form: Record<string, unknown> | null;
  } = $props();

  let inStore = $derived(redeemsInStore(redemption));
  let linkWord = $derived(inStore ? 'gift link' : 'ordering link');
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
      ? `to their gift: order online${onlineHost ? ` at ${onlineHost}` : ''}, or redeem in store in front of your staff`
      : redemption === 'in-store'
        ? 'to their gift, redeemed in store in front of your staff'
        : onlineHost
          ? `to ${onlineHost}, this offer's own link`
          : 'to your ordering site'
  );

  const num = new Intl.NumberFormat('en-US');

  // Convenience only; the server rejects a past time regardless.
  let nowLocal = $derived(dateTimeLocalInZone(new Date(), timezone));

  // The "Send at" value is a wall clock in the restaurant's zone, so it is
  // parsed field by field: `new Date(string)` would read it in the browser's zone.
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

  // The "new offer" dialog's errors are held here rather than in `form`, so a
  // failed create never raises the page-level alert.
  let offerOpen = $state(false);
  let offerSubmitting = $state(false);
  let offerError = $state<string | null>(null);

  // Seeded once and then owned by the form, so a re-render cannot clobber what is being typed.
  let values = $state(
    untrack(() => ({
      name: broadcast.name,
      channels: broadcast.channels,
      smsBody: broadcast.smsBody,
      subject: broadcast.subject,
      body: broadcast.body,
      templateId: broadcast.templateId ?? '',
      // The inverse of how the server parsed it, so a saved value reloads as the string picked.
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

  let sendsEmail = $derived(sendsEmailOn(values.channels));
  let sendsText = $derived(sendsSmsOn(values.channels));

  // A template the map has no entry for falls back to the worst-case with-offer
  // floor, never the code-less budget.
  let smsRoom = $derived(
    values.templateId
      ? (smsBudget.byTemplate[values.templateId] ?? smsBudget.withOfferFloor)
      : smsBudget.withoutOffer
  );
  let smsUsed = $derived(septets(gsm7(values.smsBody)));
  let smsOver = $derived(smsUsed > smsRoom);

  let selectedTemplate = $derived(templates.find((t) => t.id === values.templateId));

  // Assembled from the same parts as the server template, `brandLead` included.
  // The link is a placeholder; its length is what the budget above accounted for.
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

  // Never calls `update()`: applyAction would replace the `form` prop and clear
  // the page-level alert. The new offer is selected only after invalidateAll,
  // because a native select bound to a value with no matching option renders blank.
  function trackNewOffer() {
    offerSubmitting = true;
    offerError = null;
    return async ({ result }: { result: ActionResult }) => {
      offerSubmitting = false;
      if (result.type === 'success' && typeof result.data?.templateId === 'string') {
        offerOpen = false;
        await invalidateAll();
        values.templateId = result.data.templateId;
        toast.success('Offer added and attached. Save to keep it.');
      } else if (result.type === 'failure') {
        offerError = (result.data?.message as string | undefined) ?? 'Something went wrong.';
      } else if (result.type === 'redirect') {
        // A signed-out session redirects to the login page; follow it.
        await applyAction(result);
      } else {
        offerError = 'Something went wrong.';
      }
    };
  }
</script>

<div class="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4">
  <a
    href={basePath}
    class="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
  >
    <ArrowLeftIcon class="size-4" />
    All campaigns
  </a>

  <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
    <!-- `h2`: both layouts that render this composer already carry the page's `h1`. -->
    <h2 class="font-display text-3xl sm:text-4xl">
      {broadcast.name || 'New one-time campaign'}
    </h2>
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
          On its way. The first emails go out within a minute. You can close this page.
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

  <div class="grid gap-4 lg:grid-cols-[1.5fr_1fr] lg:items-start">
    <section class="flex flex-col gap-4 {CARD}">
      <div>
        <h3 class={CARD_TITLE}>Message</h3>
        <p class="mt-1 {HINT}">
          {#if editable}
            Written as plain text. Blank lines become paragraphs.
          {:else}
            This campaign has been sent, so its message is now a record of what went out.
          {/if}
        </p>
      </div>

      <form method="post" action="?/save" use:enhance={track}>
        <Field.FieldGroup>
          <Field.Field>
            <Field.FieldLabel for="name" class={LABEL}>Name</Field.FieldLabel>
            <Input
              id="name"
              name="name"
              bind:value={values.name}
              disabled={!editable}
              required
              class={INPUT}
            />
            <Field.FieldDescription class={HINT}
              >Yours, for finding it later.</Field.FieldDescription
            >
          </Field.Field>

          <Field.Field>
            <Field.FieldLabel for="channels" class={LABEL}>Send by</Field.FieldLabel>
            <NativeSelect.Root
              id="channels"
              name="channels"
              bind:value={values.channels}
              disabled={!editable}
              class={SELECT}
            >
              <NativeSelect.Option value="email">Email</NativeSelect.Option>
              <NativeSelect.Option value="both">Email and text</NativeSelect.Option>
              <NativeSelect.Option value="sms">Text only</NativeSelect.Option>
            </NativeSelect.Root>
            <Field.FieldDescription class={HINT}>
              Guests hear from you on the channels they agreed to: everyone gets the email, and the
              text goes to those who ticked the box for it.
            </Field.FieldDescription>
          </Field.Field>

          {#if sendsEmail}
            <Field.Field>
              <Field.FieldLabel for="subject" class={LABEL}>Subject</Field.FieldLabel>
              <Input
                id="subject"
                name="subject"
                bind:value={values.subject}
                disabled={!editable}
                required
                class={INPUT}
              />
            </Field.Field>

            <Field.Field>
              <Field.FieldLabel for="body" class={LABEL}>Message</Field.FieldLabel>
              <Textarea
                id="body"
                name="body"
                rows={10}
                bind:value={values.body}
                disabled={!editable}
                required
                class={TEXTAREA}
              />
              <Field.FieldDescription class={HINT}>
                Guests see their first name above this. Don't add a sign-off with an unsubscribe
                link. One is added for you.
              </Field.FieldDescription>
            </Field.Field>
          {:else}
            <!-- Carried, so switching back to email does not lose copy already written. -->
            <input type="hidden" name="subject" value={values.subject} />
            <input type="hidden" name="body" value={values.body} />
          {/if}

          {#if sendsText}
            <Field.Field>
              <Field.FieldLabel for="smsBody" class={LABEL}>Text message</Field.FieldLabel>
              <Textarea
                id="smsBody"
                name="smsBody"
                rows={3}
                bind:value={values.smsBody}
                disabled={!editable}
                required
                class="{TEXTAREA} {smsOver ? 'border-destructive' : ''}"
              />
              <Field.FieldDescription class={HINT}>
                {#if smsOver}
                  <span class="flex items-center gap-1.5 font-medium text-destructive">
                    <CircleAlertIcon class="size-3.5 shrink-0" />
                    {smsUsed}/{smsRoom} characters. Trim it to fit one message.
                  </span>
                {:else}
                  <span class="tabular-nums">{smsUsed}/{smsRoom} characters.</span>
                {/if}
                Your name, the {values.templateId
                  ? `${linkWord}${selectedTemplate?.promoCode ? ', the code' : ''} `
                  : ''}and "Reply STOP to opt out" are added for you, and take the rest of the one
                message a text can be.
              </Field.FieldDescription>
              {#if values.smsBody}
                <!-- No segment count: the assembled string carries a placeholder
                     link, so a count taken from it would be of a message nobody receives. -->
                <div class="pt-1">
                  <SmsPreview {restaurantName} body={smsPreview} />
                </div>
              {/if}
            </Field.Field>
          {:else}
            <input type="hidden" name="smsBody" value={values.smsBody} />
          {/if}

          <Field.Field>
            <Field.FieldLabel for="templateId" class={LABEL}>Offer</Field.FieldLabel>
            <NativeSelect.Root
              id="templateId"
              name="templateId"
              bind:value={values.templateId}
              disabled={!editable}
              class={SELECT}
            >
              <NativeSelect.Option value="">No offer, just a message</NativeSelect.Option>
              {#each templates as t (t.id)}
                <NativeSelect.Option value={t.id}>{t.name} · {t.description}</NativeSelect.Option>
              {/each}
            </NativeSelect.Root>
            <Field.FieldDescription class={HINT}>
              With an offer, every guest gets their own tracked link {linkOpens}{selectedTemplate?.promoCode
                ? ` and the code ${selectedTemplate.promoCode}`
                : ''}. Without one, this is an announcement.
            </Field.FieldDescription>
          </Field.Field>

          {#if editable}
            <!-- Wrapped: a vertical `Field` puts `w-full` on every direct child. -->
            <div class="flex flex-wrap gap-2.5">
              <Button
                type="submit"
                variant="ghost"
                size="cta-sm"
                disabled={submitting}
                class={CHARCOAL_BTN}
              >
                {#if submitting}<Spinner />{/if}
                Save draft
              </Button>

              <Dialog.Root
                bind:open={offerOpen}
                onOpenChange={(open) => {
                  if (open) offerError = null;
                }}
              >
                <Dialog.Trigger>
                  {#snippet child({ props })}
                    <!-- type="button": a bare <button> inside the save form submits it. -->
                    <Button
                      {...props}
                      type="button"
                      variant="outline"
                      size="cta-sm"
                      class={OUTLINE_BTN}
                    >
                      New offer
                    </Button>
                  {/snippet}
                </Dialog.Trigger>
                <!-- `Dialog.Content` is portalled, so the form inside it is not nested in the save form. -->
                <Dialog.Content class={DIALOG}>
                  <Dialog.Header class={DIALOG_HEAD}>
                    <Dialog.Title class={DIALOG_TITLE}>New offer</Dialog.Title>
                    <Dialog.Description class={DIALOG_TEXT}>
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
                          <Field.FieldLabel for="newTemplateName" class={LABEL}>
                            Name
                          </Field.FieldLabel>
                          <Input
                            id="newTemplateName"
                            name="templateName"
                            placeholder="Slow Tuesday"
                            required
                            class={INPUT}
                          />
                          <Field.FieldDescription class={HINT}>
                            Your label, never shown to guests.
                          </Field.FieldDescription>
                        </Field.Field>
                        <Field.Field>
                          <Field.FieldLabel for="newTemplatePromoCode" class={LABEL}>
                            Promo code
                          </Field.FieldLabel>
                          <Input
                            id="newTemplatePromoCode"
                            name="templatePromoCode"
                            maxlength={16}
                            placeholder="BOGOPIZZA"
                            class="{INPUT} font-mono tracking-[0.1em] uppercase"
                          />
                          <Field.FieldDescription class={HINT}>
                            Optional: the code guests enter at your ordering checkout.
                          </Field.FieldDescription>
                        </Field.Field>
                      </div>
                      <Field.Field>
                        <Field.FieldLabel for="newTemplateDescription" class={LABEL}>
                          Offer
                        </Field.FieldLabel>
                        <Textarea
                          id="newTemplateDescription"
                          name="templateDescription"
                          rows={2}
                          placeholder="A free starter on your next visit"
                          required
                          class={TEXTAREA}
                        />
                        <Field.FieldDescription class={HINT}>
                          Shown to guests exactly as written.
                        </Field.FieldDescription>
                      </Field.Field>
                    </Field.FieldGroup>
                    <Dialog.Footer class="{DIALOG_FOOT} mt-6">
                      <Dialog.Close>
                        {#snippet child({ props })}
                          <Button
                            {...props}
                            type="button"
                            variant="outline"
                            size="cta-sm"
                            class={OUTLINE_BTN}
                          >
                            Cancel
                          </Button>
                        {/snippet}
                      </Dialog.Close>
                      <Button
                        type="submit"
                        variant="ghost"
                        size="cta-sm"
                        disabled={offerSubmitting}
                        class={CHARCOAL_BTN}
                      >
                        {#if offerSubmitting}<Spinner />{/if}
                        Add offer
                      </Button>
                    </Dialog.Footer>
                  </form>
                </Dialog.Content>
              </Dialog.Root>
            </div>
          {/if}
        </Field.FieldGroup>
      </form>
    </section>

    <div class="flex flex-col gap-4 lg:sticky lg:top-6">
      <section class="flex flex-col gap-4 {CARD}">
        <div>
          <h3 class={CARD_TITLE}>Send</h3>
          <p class="mt-1 {HINT}">
            {#if broadcast.status === 'sent'}
              <span class="font-bold text-foreground tabular-nums">
                {num.format(broadcast.progress.sent)}
                guest{broadcast.progress.sent === 1 ? '' : 's'}
              </span> reached
            {:else}
              <span class="font-bold text-foreground tabular-nums">
                {num.format(recipients)} guest{recipients === 1 ? '' : 's'}
              </span> on your list right now
            {/if}
          </p>
        </div>

        {#if editable}
          <Field.Field>
            <Field.FieldLabel for="scheduledFor" class={LABEL}>Send at</Field.FieldLabel>
            <Input
              id="scheduledFor"
              name="scheduledFor"
              type="datetime-local"
              min={nowLocal}
              bind:value={values.scheduledFor}
              form="start-form"
              class={INPUT}
            />
            <Field.FieldDescription class={HINT}>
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
                  {scheduledLabel}
                  <ArrowRightIcon />
                </Button>
              {/snippet}
            </AlertDialog.Trigger>
            <AlertDialog.Content class={DIALOG}>
              <AlertDialog.Header class={DIALOG_HEAD}>
                <AlertDialog.Title class={DIALOG_TITLE}>
                  Send to {num.format(recipients)} guest{recipients === 1 ? '' : 's'}?
                </AlertDialog.Title>
                <AlertDialog.Description class={DIALOG_TEXT}>
                  This cannot be undone once it starts. You can stop it partway, but anyone already
                  reached stays reached.
                  {#if sendsText}
                    Texts cost money to send, and a guest who replies STOP stops hearing from every
                    restaurant on our number.
                  {/if}
                  {#if sendsEmail}
                    Send yourself a test first if you haven't.
                  {/if}
                </AlertDialog.Description>
              </AlertDialog.Header>
              <AlertDialog.Footer class={DIALOG_FOOT}>
                <AlertDialog.Cancel size="cta-sm" class={OUTLINE_BTN}>Cancel</AlertDialog.Cancel>
                <form id="start-form" method="post" action="?/start" use:enhance={track}>
                  <input type="hidden" name="scheduledFor" value={values.scheduledFor} />
                  <AlertDialog.Action
                    type="submit"
                    variant="cta"
                    size="cta-sm"
                    disabled={submitting}
                  >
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
                <Button {...props} variant="outline" size="cta-sm" class="w-full {OUTLINE_BTN}">
                  Stop sending
                </Button>
              {/snippet}
            </AlertDialog.Trigger>
            <AlertDialog.Content class={DIALOG}>
              <AlertDialog.Header class={DIALOG_HEAD}>
                <AlertDialog.Title class={DIALOG_TITLE}>Stop this campaign?</AlertDialog.Title>
                <AlertDialog.Description class={DIALOG_TEXT}>
                  Nobody else will be reached. The
                  {num.format(broadcast.progress.sent)} already sent cannot be recalled.
                </AlertDialog.Description>
              </AlertDialog.Header>
              <AlertDialog.Footer class={DIALOG_FOOT}>
                <AlertDialog.Cancel size="cta-sm" class={OUTLINE_BTN}>
                  Keep sending
                </AlertDialog.Cancel>
                <form method="post" action="?/cancel" use:enhance={track}>
                  <AlertDialog.Action
                    type="submit"
                    variant="destructive"
                    size="cta-sm"
                    class="font-bold"
                  >
                    Stop it
                  </AlertDialog.Action>
                </form>
              </AlertDialog.Footer>
            </AlertDialog.Content>
          </AlertDialog.Root>
        {/if}

        {#if broadcast.status === 'sent'}
          <p class="{HINT} text-[15px]">
            To send again, make a new one-time campaign, so each send keeps its own numbers.
          </p>
        {/if}
      </section>

      <!-- The test send is the email alone; no SMS test, since it spends money per click. -->
      {#if sendsEmail && editable}
        <section class="flex flex-col gap-4 {CARD}">
          <div>
            <h3 class={CARD_TITLE}>Send a test</h3>
            <p class="mt-1 {HINT}">
              {#if sendsText}
                Emails the email half to one address, with a sample link. The text is shown in the
                preview under its field. Not recorded.
              {:else}
                Goes to one address, with a sample link. Not recorded.
              {/if}
            </p>
          </div>
          <form method="post" action="?/test" use:enhance={track}>
            <Field.FieldGroup>
              <Field.Field>
                <Field.FieldLabel for="to" class={LABEL}>Address</Field.FieldLabel>
                <Input
                  id="to"
                  name="to"
                  type="email"
                  placeholder="you@example.com"
                  required
                  class={INPUT}
                />
              </Field.Field>
              <div>
                <Button
                  type="submit"
                  variant="outline"
                  size="cta-sm"
                  disabled={submitting}
                  class={OUTLINE_BTN}
                >
                  {#if submitting}<Spinner />{/if}
                  Send test
                </Button>
              </div>
            </Field.FieldGroup>
          </form>
        </section>
      {/if}

      {#if broadcast.status === 'draft'}
        <form method="post" action="?/remove" use:enhance={track}>
          <Button
            type="submit"
            variant="ghost"
            class="self-start px-0 font-medium text-destructive hover:bg-transparent hover:text-destructive"
          >
            Delete this draft
          </Button>
        </form>
      {/if}
    </div>
  </div>

  {#if sendsEmail}
    <section class="flex flex-col gap-4 {CARD}">
      <div>
        <h3 class={CARD_TITLE}>Email preview</h3>
        <p class="mt-1 {HINT}">Exactly what a guest receives, from the same code that sends it.</p>
      </div>
      <div
        class="flex flex-col gap-2 rounded-2xl bg-background p-4 text-[13px] text-muted-foreground"
      >
        <p><span class="font-bold text-foreground">From</span> {restaurantName}</p>
        <p>
          <span class="font-bold text-foreground">Subject</span>
          {broadcast.subject || 'No subject yet'}
        </p>
        <!-- srcdoc + sandbox="", so the composed body cannot run anything or reach the page. -->
        <EmailPreview
          subject={broadcast.subject}
          html={previewHtml}
          class="mt-1 h-130 rounded-xl"
        />
      </div>
    </section>
  {/if}
</div>
