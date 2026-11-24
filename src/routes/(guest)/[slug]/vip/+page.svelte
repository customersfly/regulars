<script lang="ts">
  import { flushSync, tick } from 'svelte';
  import { enhance } from '$app/forms';
  import Seo from '#lib/components/seo.svelte';
  import DemoStepper from '#lib/components/demo/demo-stepper.svelte';
  import GuestPage from '#lib/components/guest/guest-page.svelte';
  import GuestMasthead from '#lib/components/guest/guest-masthead.svelte';
  import Ticket from '#lib/components/guest/ticket.svelte';
  import Stamp from '#lib/components/guest/stamp.svelte';
  import { offerPath } from '#lib/guest-links.js';
  // The server's own shape: it stays the authority, this only saves a round trip.
  import { EMAIL_RE, SIGNUP_MESSAGES } from '#lib/input-shapes.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import { Input } from '#lib/components/ui/input/index.js';
  import { Checkbox } from '#lib/components/ui/checkbox/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import * as Field from '#lib/components/ui/field/index.js';
  import * as NativeSelect from '#lib/components/ui/native-select/index.js';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import { ErrorSummary } from '#lib/components/ui/error-summary/index.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import SendIcon from '@lucide/svelte/icons/send';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  const months = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December'
  ];
  const days = Array.from({ length: 31 }, (_, i) => i + 1);
  // Printed on the gift ticket's stub.
  const TREAT = 'Plus the occasional treat, only for VIPs.';

  // The fields in page order: the first one with a problem takes focus.
  type SignupField = 'name' | 'email' | 'phone' | 'birthday' | 'consent';
  const FIELDS: SignupField[] = ['name', 'email', 'phone', 'birthday', 'consent'];
  const controlId = (field: string) => (field === 'birthday' ? 'birthdayMonth' : field);

  let submitting = $state(false);
  /** Problems the page found before sending, all at once, in the server's words. */
  let clientErrors = $state<Partial<Record<SignupField, string>>>({});
  /** A new attempt is under way, so the last refusal no longer describes the form. */
  let stale = $state(false);
  let resultHeading = $state<HTMLElement>();
  let summary = $state<HTMLElement | null>(null);

  // The input a server refusal is about, shown under it and focused. A refusal
  // about the whole signup has no field and stays above the button.
  let invalidField = $derived(form && 'field' in form ? form.field : null);
  let formMessage = $derived(form && 'message' in form ? form.message : null);
  const errorFor = (field: SignupField) =>
    clientErrors[field] ?? (!stale && invalidField === field ? formMessage : null);
  // `true` or absent, as `data-invalid` and `aria-invalid` want it. Each control
  // also names its error by id itself: the Field's own wiring runs only once the
  // page has hydrated, and this form also works as a plain POST.
  const invalid = (field: SignupField) => Boolean(errorFor(field)) || undefined;
  // Two or more problems are also listed above the fields, each a link to its field.
  let summaryErrors = $derived(
    FIELDS.flatMap((field) => {
      const message = errorFor(field);
      return message ? [[controlId(field), message] as const] : [];
    })
  );
  const clear = (field: SignupField) => {
    if (clientErrors[field]) clientErrors = { ...clientErrors, [field]: undefined };
  };

  function check(formData: FormData): Partial<Record<SignupField, string>> {
    const text = (name: string) => String(formData.get(name) ?? '').trim();
    const errors: Partial<Record<SignupField, string>> = {};
    if (!text('name')) errors.name = SIGNUP_MESSAGES.name;
    if (!EMAIL_RE.test(text('email'))) errors.email = SIGNUP_MESSAGES.email;
    if (!text('phone')) errors.phone = SIGNUP_MESSAGES.phone;
    if (Boolean(text('birthdayMonth')) !== Boolean(text('birthdayDay'))) {
      errors.birthday = SIGNUP_MESSAGES.birthday;
    }
    if (formData.get('consent') !== 'on') errors.consent = SIGNUP_MESSAGES.consent;
    return errors;
  }

  let succeeded = $derived(form && 'status' in form ? form : null);
  // Only for a new signup of the demo restaurant. A real restaurant's guest
  // gets the token by message alone: it is the credential.
  let continueToken = $derived(succeeded && 'token' in succeeded ? succeeded.token : null);

  // Which channels actually delivered; both can fail independently.
  let emailSent = $derived(Boolean(succeeded && 'emailSent' in succeeded && succeeded.emailSent));
  let smsSent = $derived(Boolean(succeeded && 'smsSent' in succeeded && succeeded.smsSent));
  let anySent = $derived(emailSent || smsSent);
  // "your phone and email" / "your phone" / "your email"
  let inbox = $derived(
    emailSent && smsSent ? 'your phone and email' : smsSent ? 'your phone' : 'your email'
  );

  // Blanks dropped, as `joinOffers` drops them.
  let welcomeGifts = $derived(
    data.restaurant.offerDescriptions.map((d) => d.trim()).filter(Boolean)
  );

  // The one line under the restaurant's name; the ticket below names the
  // gifts. A guest who came through a friend's link is told whose.
  let opening = $derived(data.invitedBy ? `${data.invitedBy} invited you. Join` : 'Join');
  let intro = $derived(
    welcomeGifts.length > 1
      ? `${opening} the VIP club for free and pick one of ${welcomeGifts.length} welcome gifts.`
      : `${opening} the VIP club for free and get a welcome gift.`
  );

  // The result, said once: the headline, a line only where something went
  // wrong or is still to do, and the ticket, whose stub says where it went.
  let headline = $derived(
    succeeded?.status === 'new'
      ? 'You’re on the list'
      : succeeded?.status === 'confirm'
        ? emailSent
          ? 'Almost there. Check your email'
          : 'Almost there'
        : 'You’re already on the list'
  );
  let note = $derived.by(() => {
    if (!succeeded) return null;
    // An unsubscribed address: nothing changes until the emailed link is
    // clicked. The reason is left to the email, which reaches the address's
    // owner rather than whoever filled the form in.
    if (succeeded.status === 'confirm') {
      return emailSent
        ? 'We’ve just sent you a message with a confirmation link. Click it to finish joining.'
        : 'We couldn’t send your confirmation link just now. Please try again in a few minutes.';
    }
    if (anySent) return null;
    if (succeeded.status === 'new') {
      return continueToken
        ? 'We couldn’t send your gift just now. Open it right here instead.'
        : 'We couldn’t send your gift just now. Please try again in a few minutes.';
    }
    return 'We couldn’t re-send your gift just now. Please try again in a few minutes.';
  });

  // The ticket on the success panel: the gift, and where it went. Only where
  // something is on its way or waiting. A re-send names no gift: a guest who
  // has picked is re-sent their pick, which this page cannot see.
  let receipt = $derived.by(() => {
    if (!succeeded || succeeded.status === 'confirm' || !(anySent || continueToken)) return null;
    const count = welcomeGifts.length;
    const resent = succeeded.status !== 'new';
    return {
      label: resent ? 'Sent again' : count > 1 ? 'Your welcome gifts' : 'Your welcome gift',
      gift: resent
        ? 'Your welcome gift'
        : count > 1
          ? `${count} gifts to pick from`
          : (welcomeGifts[0] ?? 'Your welcome gift'),
      where: anySent ? `On its way to ${inbox}` : 'Saved and waiting below'
    };
  });
</script>

<Seo
  title="{data.restaurant.name} VIP Club"
  description="Join the {data.restaurant.name} VIP list and get a welcome gift on your next visit."
/>

{#snippet caps(text: string)}
  <span
    class="block text-[11px] leading-none font-bold tracking-[0.14em] text-muted-foreground uppercase"
  >
    {text}
  </span>
{/snippet}

<GuestPage accent={data.restaurant.accent}>
  {#snippet stepper()}
    {#if data.restaurant.isDemo}
      <DemoStepper step={1} tone="paper" />
    {/if}
  {/snippet}

  {#if data.restaurant.isDemo && !succeeded}
    <p class="mb-6 text-center text-sm text-muted-foreground">
      This is what your guests see after scanning the table QR code.
    </p>
  {/if}

  <!-- The name heads the form; after it, the result's own headline does, and
       the name steps down so it is printed once at size. -->
  <GuestMasthead
    name={data.restaurant.name}
    logoKey={data.restaurant.logoKey}
    heading={!succeeded}
    size={succeeded ? 'sm' : 'lg'}
  />

  {#if succeeded}
    <section class="mt-6 flex flex-col items-center gap-6 text-center">
      <div class="flex flex-col items-center gap-3 px-2">
        <!-- Focused when the result arrives, so it is read out and keyboard users start here. -->
        <h1
          bind:this={resultHeading}
          tabindex="-1"
          class="font-display text-[2.25rem] text-balance outline-none"
        >
          {headline}
        </h1>
        {#if note}
          <p class="text-base leading-normal text-pretty text-muted-foreground">{note}</p>
        {/if}
      </div>

      <!-- The gift as the ticket the email carries, stamped: the guest sees
           the object they just earned, and where it went. -->
      {#if receipt}
        <Ticket class="w-full text-left">
          {@render caps(receipt.label)}
          <p class="mt-2.5 font-display text-[1.75rem] text-balance text-primary-ink">
            {receipt.gift}
          </p>
          {#snippet stub()}
            <div class="flex items-center justify-between gap-4">
              <p class="flex items-start gap-2.5 text-small leading-snug text-pretty">
                <SendIcon class="mt-0.5 size-4 shrink-0 text-primary-ink" aria-hidden="true" />
                {receipt.where}
              </p>
              <Stamp label="Joined" detail="VIP club" class="-my-1 me-1" />
            </div>
          {/snippet}
        </Ticket>
      {/if}

      <div class="flex w-full flex-col items-center gap-3">
        {#if continueToken}
          {#if anySent && data.restaurant.isDemo}
            <p class="text-sm text-pretty text-muted-foreground">
              In real life your guest opens the message on their phone. To keep the demo moving,
              continue right here.
            </p>
          {/if}
          <!-- The same tracked link the message carries: the screen's one action. -->
          <Button href={offerPath(continueToken)} size="guest" class="w-full">
            Open your gift
            <ArrowRightIcon data-icon="inline-end" />
          </Button>
          {#if data.restaurant.isDemo}
            <!-- Without this the demo's second beat is only reachable from the hub. -->
            <a
              href="/demo/messages"
              class="inline-flex min-h-11 items-center text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              Or read the message it came in
            </a>
          {/if}
        {:else if data.restaurant.isDemo}
          <Button href="/demo/dashboard" size="guest" class="w-full">
            See the owner dashboard
            <ArrowRightIcon data-icon="inline-end" />
          </Button>
        {/if}
      </div>
    </section>
  {:else}
    <p class="mt-5 px-3 text-center text-lede leading-[1.5] text-balance">{intro}</p>

    <!-- What the guest gets, printed as the ticket the email and the offer
         page carry, before the four fields they give for it. -->
    {#if welcomeGifts.length > 0}
      <Ticket class="mt-6">
        {#if welcomeGifts.length > 1}
          <ol class="-my-2">
            {#each welcomeGifts as description, index (index)}
              <li
                class={[
                  'grid grid-cols-[1.75rem_minmax(0,1fr)] items-baseline gap-2 py-2.5',
                  index > 0 && 'border-t border-border'
                ]}
              >
                <span class="font-display text-xl text-primary-ink" aria-hidden="true">
                  {index + 1}
                </span>
                <span class="text-lede leading-snug font-bold -tracking-[0.01em] text-pretty">
                  {description}
                </span>
              </li>
            {/each}
          </ol>
        {:else}
          {@render caps('Your welcome gift')}
          <p class="mt-2.5 font-display text-[1.75rem] text-balance text-primary-ink">
            {welcomeGifts[0]}
          </p>
        {/if}
        {#snippet stub()}
          <p class="text-caption leading-snug text-muted-foreground">{TREAT}</p>
        {/snippet}
      </Ticket>
    {:else}
      <p class="mt-3 text-center text-caption text-muted-foreground">{TREAT}</p>
    {/if}

    <section class="mt-8">
      <!-- `novalidate`: the page checks every field at once and says what to
           fix under each in one voice, rather than the browser's bubbles one
           at a time. The server checks again and has the last word. -->
      <form
        method="post"
        novalidate
        use:enhance={({ formData, cancel }) => {
          const errors = check(formData);
          clientErrors = errors;
          stale = true;
          const found = FIELDS.filter((field) => errors[field]);
          if (found.length) {
            cancel();
            // One problem: its field takes focus. Several: the summary does.
            flushSync();
            (found.length > 1 ? summary : document.getElementById(controlId(found[0])))?.focus();
            return;
          }
          submitting = true;
          return async ({ result, update }) => {
            submitting = false;
            await update();
            stale = false;
            await tick();
            if (result.type === 'success') {
              resultHeading?.focus();
              return;
            }
            const field =
              result.type === 'failure' && typeof result.data?.field === 'string'
                ? result.data.field
                : null;
            if (field) document.getElementById(controlId(field))?.focus();
          };
        }}
      >
        {#snippet fieldError(field: SignupField)}
          {#if errorFor(field)}
            <Field.FieldError id="{field}-error">{errorFor(field)}</Field.FieldError>
          {/if}
        {/snippet}
        {#snippet textField(
          field: 'name' | 'email' | 'phone',
          label: string,
          type: 'text' | 'email' | 'tel',
          autocomplete: 'name' | 'email' | 'tel'
        )}
          <Field.Field data-invalid={invalid(field)}>
            <Field.FieldLabel for={field}>{label}</Field.FieldLabel>
            <!-- White on the cream paper, as the printed card is. -->
            <Input
              id={field}
              class="bg-card md:text-base"
              name={field}
              {type}
              {autocomplete}
              inputmode={type === 'tel' ? 'tel' : undefined}
              autocapitalize={field === 'name' ? 'words' : field === 'email' ? 'none' : undefined}
              spellcheck={field === 'email' ? false : undefined}
              enterkeyhint="next"
              required
              aria-invalid={invalid(field)}
              aria-describedby={errorFor(field) ? `${field}-error` : undefined}
              value={form?.values?.[field] ?? ''}
              oninput={() => clear(field)}
            />
            {@render fieldError(field)}
          </Field.Field>
        {/snippet}
        <Field.FieldGroup>
          <ErrorSummary errors={summaryErrors} bind:ref={summary} />
          {@render textField('name', 'Full name', 'text', 'name')}
          {@render textField('email', 'Email', 'email', 'email')}
          {@render textField('phone', 'Phone number', 'tel', 'tel')}

          <Field.Field data-invalid={invalid('birthday')}>
            <!-- The reason is the label: one line instead of a label and a hint. -->
            <Field.FieldLabel for="birthdayMonth">
              Birthday treat <span class="font-normal text-muted-foreground">(optional)</span>
            </Field.FieldLabel>
            <!-- Option values are strings so a restored form value re-selects
                 after a failed submit. -->
            <div class="grid grid-cols-2 gap-2">
              <NativeSelect.Root
                id="birthdayMonth"
                name="birthdayMonth"
                aria-label="Birthday treat (optional), month"
                autocomplete="bday-month"
                size="lg"
                class="w-full [&>select]:bg-card"
                aria-invalid={invalid('birthday')}
                aria-describedby={errorFor('birthday') ? 'birthday-error' : undefined}
                value={form?.values?.birthdayMonth ?? ''}
                onchange={() => clear('birthday')}
              >
                <NativeSelect.Option value="">Month</NativeSelect.Option>
                {#each months as month, i (month)}
                  <NativeSelect.Option value={String(i + 1)}>{month}</NativeSelect.Option>
                {/each}
              </NativeSelect.Root>
              <NativeSelect.Root
                name="birthdayDay"
                autocomplete="bday-day"
                aria-label="Birthday treat, day"
                size="lg"
                class="w-full [&>select]:bg-card"
                aria-invalid={invalid('birthday')}
                aria-describedby={errorFor('birthday') ? 'birthday-error' : undefined}
                value={form?.values?.birthdayDay ?? ''}
                onchange={() => clear('birthday')}
              >
                <NativeSelect.Option value="">Day</NativeSelect.Option>
                {#each days as day (day)}
                  <NativeSelect.Option value={String(day)}>{day}</NativeSelect.Option>
                {/each}
              </NativeSelect.Root>
            </div>
            {@render fieldError('birthday')}
          </Field.Field>
          <!-- The whole row is the tap target: the label's ::after stretches
               over it. The privacy link sits above that layer. Invalid, only
               the row's edge and the message turn red; the words stay dark. -->
          <Field.Field
            orientation="horizontal"
            class="relative min-h-12 w-auto gap-3 rounded-xl border-2 border-transparent bg-secondary p-3 data-invalid:border-destructive"
            data-invalid={invalid('consent')}
          >
            <Checkbox
              id="consent"
              name="consent"
              size="lg"
              aria-invalid={invalid('consent')}
              aria-describedby={errorFor('consent') ? 'consent-error' : undefined}
              onCheckedChange={(checked) => {
                if (checked) clear('consent');
              }}
            />
            <Field.FieldContent>
              <Field.FieldLabel
                for="consent"
                class="font-normal after:absolute after:inset-0 after:cursor-pointer after:rounded-xl after:content-['']"
              >
                Yes, send me my welcome gift and occasional offers from {data.restaurant.name} by email
                and text.
              </Field.FieldLabel>
              <!-- Before the compliance text, or the error lands 130px below the box. -->
              {@render fieldError('consent')}
              <Field.FieldDescription class="text-caption leading-[1.45]">
                Sent by {data.restaurant.name} via CustomersFly. Up to about 6 messages a month. Msg &amp;
                data rates may apply. Reply STOP to opt out, HELP for help. Unsubscribe anytime. See our
                <a
                  class="relative z-10 underline underline-offset-2 hover:text-foreground"
                  href="/privacy"
                >
                  Privacy Policy
                </a>.
              </Field.FieldDescription>
            </Field.FieldContent>
          </Field.Field>
          {#if data.restaurant.isDemo}
            <Field.Field orientation="horizontal">
              <Checkbox id="lead" name="lead" checked={form?.values?.lead ?? false} />
              <Field.FieldLabel for="lead" class="font-normal">
                I run a restaurant. Tell me about CustomersFly.
              </Field.FieldLabel>
            </Field.Field>
          {/if}

          {#if formMessage && !invalidField && !stale}
            <Alert.Root variant="destructive">
              <CircleAlertIcon />
              <Alert.Description>{formMessage}</Alert.Description>
            </Alert.Root>
          {/if}

          <!-- The partner code this page was opened from; the action resolves it again. -->
          {#if data.via}
            <input type="hidden" name="via" value={data.via} />
          {/if}
          <!-- The friend's link this page was opened from, on the same terms. -->
          {#if data.ref}
            <input type="hidden" name="ref" value={data.ref} />
          {/if}

          <Button type="submit" size="guest" class="w-full" pending={submitting}>
            {#if submitting}
              <Spinner />
            {/if}
            Join the club
          </Button>
        </Field.FieldGroup>
      </form>
    </section>
  {/if}
</GuestPage>
