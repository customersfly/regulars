<script lang="ts">
  import { enhance } from '$app/forms';
  import Seo from '$lib/components/seo.svelte';
  import DemoStepper from '$lib/components/demo/demo-stepper.svelte';
  import GuestPage from '$lib/components/guest/guest-page.svelte';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import MenuRule from '$lib/components/guest/menu-rule.svelte';
  import { midSentence } from '$lib/offer-text';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Checkbox } from '$lib/components/ui/checkbox';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Field from '$lib/components/ui/field';
  import * as NativeSelect from '$lib/components/ui/native-select';
  import * as Alert from '$lib/components/ui/alert';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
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

  let submitting = $state(false);
  let consentError = $state(false);

  // The input a server refusal is about. Shown under that input and focused,
  // so a guest on a phone is not left scrolling for the field an alert at the
  // bottom of the form was talking about. A refusal about the whole signup
  // (rate limits, a duplicate) has no field and stays above the button.
  let invalidField = $derived(form && 'field' in form ? form.field : null);
  let formMessage = $derived(form && 'message' in form ? form.message : null);
  const errorId = (field: string) => `${field}-error`;
  let succeeded = $derived(form && 'status' in form ? form : null);
  // Only present for a genuinely new signup of the demo restaurant, whose
  // walkthrough hands the link over directly. A real restaurant's guest is
  // sent it and shown nothing here — the token is the credential.
  let continueToken = $derived(succeeded && 'token' in succeeded ? succeeded.token : null);

  // Which channels actually delivered. Both can fail independently and neither
  // is fatal, so every line of the confirmation card reads from these rather
  // than assuming email — the 'confirm' status carries neither flag.
  let emailSent = $derived(
    succeeded && 'emailSent' in succeeded ? succeeded.emailSent !== false : false
  );
  let smsSent = $derived(succeeded && 'smsSent' in succeeded ? succeeded.smsSent === true : false);
  let anySent = $derived(emailSent || smsSent);
  // "your phone and your email" / "your phone" / "your email"
  let inbox = $derived(
    emailSent && smsSent ? 'your phone and your email' : smsSent ? 'your phone' : 'your email'
  );
  // "text and email" / "text" / "email"
  let channel = $derived(emailSent && smsSent ? 'text and email' : smsSent ? 'text' : 'email');

  // The welcome set as the guest will meet it, blanks dropped for the reason
  // `joinOffers` drops them: a blank description is a provisioning fault.
  let welcomeGifts = $derived(
    data.restaurant.offerDescriptions.map((d) => d.trim()).filter(Boolean)
  );

  /**
   * The ticket stub at the top of the success panel: the gift, and where it
   * went. Only where something is on its way or waiting — an unsubscribed
   * address has been sent a confirmation, not a gift, and a failed send on a
   * real restaurant has nothing to point at. A re-send names no gift: a guest
   * who has already picked is re-sent their pick, which this page cannot see.
   */
  let stub = $derived.by(() => {
    if (!succeeded || succeeded.status === 'confirm' || !(anySent || continueToken)) return null;
    const count = welcomeGifts.length;
    const gift =
      succeeded.status !== 'new'
        ? 'Your welcome gift'
        : count > 1
          ? `${count} gifts — pick yours from ${anySent ? 'the message' : 'the page below'}`
          : (welcomeGifts[0] ?? 'Your welcome gift');
    const where = anySent ? `On its way to ${inbox}` : 'Saved and waiting below';
    return { gift, where };
  });
</script>

<Seo
  title="{data.restaurant.name} VIP Club"
  description="Join the {data.restaurant.name} VIP list and get a welcome gift on your next visit."
/>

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

  {#if succeeded}
    <section class="paper-card px-6 py-10 text-center sm:px-10">
      {#if stub}
        <!-- A stub of the gift itself rather than an icon in a circle: what the
             guest just earned, and where it went. The inbox wording reads the
             same flags as every sentence below it. -->
        <div
          class="mx-auto mb-6 max-w-xs rounded-xl border-2 border-dashed border-primary-ink/30 px-5 py-4"
        >
          <p class="font-display text-lg leading-snug text-balance text-primary-ink italic">
            {stub.gift}
          </p>
          <p class="mt-2 text-sm text-muted-foreground">{stub.where}</p>
        </div>
      {/if}
      <p class="mb-3 text-[11px] font-semibold tracking-[0.3em] text-primary-ink uppercase">
        {data.restaurant.name}
      </p>
      {#if succeeded.status === 'new'}
        <h1 class="font-display text-3xl leading-tight text-balance sm:text-4xl">
          You're officially a {data.restaurant.name} VIP!
        </h1>
        <p class="mt-3 text-base text-muted-foreground">
          {anySent
            ? `Check ${inbox} for your complimentary gift.`
            : continueToken
              ? 'Your welcome gift is ready below.'
              : "We couldn't send your gift just now. Please try again in a few minutes."}
        </p>
      {:else if succeeded.status === 'confirm'}
        <!-- This address had unsubscribed, so nothing has been changed yet
             and only the confirmation link can change it. The reason is
             left to the email: it reaches the address's owner, and this
             screen reaches whoever filled the form in. -->
        <h1 class="font-display text-3xl leading-tight text-balance sm:text-4xl">
          Almost there — check your email
        </h1>
        <p class="mt-3 text-base text-muted-foreground">
          We've just sent you a message with a confirmation link. Click it to finish joining.
        </p>
      {:else}
        <h1 class="font-display text-3xl leading-tight text-balance sm:text-4xl">
          You're already a VIP
        </h1>
        <p class="mt-3 text-base text-muted-foreground">
          {anySent
            ? `We've re-sent your offer by ${channel}.`
            : "We couldn't re-send your offer just now — please try again in a few minutes."}
        </p>
      {/if}

      <!-- The rule only when something follows it: a failed re-send on a
           real restaurant ends at its sentence. -->
      {#if continueToken || (succeeded.status === 'resent' && anySent) || data.restaurant.isDemo}
        <MenuRule class="mx-auto my-7 max-w-48" />
      {/if}

      <div class="flex flex-col items-center gap-3">
        {#if continueToken}
          {#if !anySent}
            <p class="text-sm text-muted-foreground">
              We couldn't send it just now — no problem, your offer is saved and waiting right here.
            </p>
          {:else if data.restaurant.isDemo}
            <p class="text-sm text-muted-foreground">
              In real life your guest opens the message on their phone — to keep the demo moving,
              continue right here.
            </p>
          {/if}
          <!-- The same tracked link the message carries: it opens the same
               offer page the text and the email do. -->
          <Button href="/go/{continueToken}" size="guest" class="px-7">
            Open your gift
            <ArrowRightIcon />
          </Button>
          {#if data.restaurant.isDemo}
            <!-- The walkthrough's own next step is the message, not the link
                 inside it. Offered as the quieter of the two so the guest
                 flow still reads first, but offered — otherwise the demo's
                 second beat is only reachable by going back to the hub. -->
            <a
              href="/demo/messages"
              class="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              Or read the message it came in
            </a>
          {/if}
        {:else if succeeded.status === 'resent' && anySent}
          <p class="text-sm text-muted-foreground">
            We just sent it to {inbox} — open it to view your offer.
          </p>
        {:else if data.restaurant.isDemo}
          <Button href="/demo/dashboard" size="guest" variant="outline" class="px-7">
            See the owner dashboard
            <ArrowRightIcon />
          </Button>
        {/if}
      </div>
    </section>
  {:else}
    <header class="mb-8 text-center">
      <BrandMark
        name={data.restaurant.name}
        logoKey={data.restaurant.logoKey}
        class="mx-auto mb-6"
      />
      <h1 class="font-display text-4xl leading-[1.05] text-balance sm:text-5xl">
        {data.restaurant.name}
      </h1>
      <MenuRule class="mx-auto my-6 max-w-40" />
      {#if welcomeGifts.length > 1}
        <!-- Several gifts are a short list, one per line: run together into a
             sentence, three of them wrapped to four lines of italic. -->
        <p class="mx-auto max-w-sm text-lg leading-snug text-foreground/85">
          Join the VIP club and pick one of {welcomeGifts.length} welcome gifts
        </p>
        <ul class="mx-auto mt-4 flex max-w-sm flex-col gap-2">
          {#each welcomeGifts as description, index (index)}
            <li
              class={[
                'font-display text-xl leading-snug text-balance text-primary-ink italic',
                index > 0 && 'border-t border-foreground/15 pt-2'
              ]}
            >
              {description}
            </li>
          {/each}
        </ul>
      {:else}
        <p class="mx-auto max-w-sm text-lg leading-snug text-foreground/85">
          Join the VIP club and get
          <span class="font-display text-[1.35em] leading-none text-primary-ink italic"
            >{midSentence(welcomeGifts[0] ?? '')}</span
          >
        </p>
      {/if}
      <p class="mx-auto mt-3 max-w-sm text-sm text-muted-foreground">
        — plus the occasional treat, only for VIPs.
      </p>
    </header>

    <section class="paper-card p-6 sm:p-8">
      <form
        method="post"
        use:enhance={({ formData, cancel }) => {
          // The consent checkbox is validated here (not via native
          // `required`) — the browser would anchor its bubble to the
          // visually-hidden input, which reads as a dead submit button
          if (formData.get('consent') !== 'on') {
            consentError = true;
            cancel();
            return;
          }
          submitting = true;
          return async ({ result, update }) => {
            submitting = false;
            await update();
            const field =
              result.type === 'failure' && typeof result.data?.field === 'string'
                ? result.data.field
                : null;
            if (field) {
              document.getElementById(field === 'birthday' ? 'birthdayMonth' : field)?.focus();
            }
          };
        }}
      >
        {#snippet fieldError(field: string)}
          {#if invalidField === field && formMessage}
            <Field.FieldError id={errorId(field)}>{formMessage}</Field.FieldError>
          {/if}
        {/snippet}
        <Field.FieldGroup>
          <Field.Field data-invalid={invalidField === 'name' ? true : undefined}>
            <Field.FieldLabel for="name">Full name</Field.FieldLabel>
            <Input
              id="name"
              class="h-11 px-3 md:text-base"
              name="name"
              autocomplete="name"
              required
              aria-invalid={invalidField === 'name' ? true : undefined}
              aria-describedby={invalidField === 'name' ? errorId('name') : undefined}
              value={form?.values?.name ?? ''}
            />
            {@render fieldError('name')}
          </Field.Field>
          <Field.Field data-invalid={invalidField === 'email' ? true : undefined}>
            <Field.FieldLabel for="email">Email</Field.FieldLabel>
            <Input
              id="email"
              class="h-11 px-3 md:text-base"
              name="email"
              type="email"
              autocomplete="email"
              required
              aria-invalid={invalidField === 'email' ? true : undefined}
              aria-describedby={invalidField === 'email' ? errorId('email') : undefined}
              value={form?.values?.email ?? ''}
            />
            {@render fieldError('email')}
          </Field.Field>
          <Field.Field data-invalid={invalidField === 'phone' ? true : undefined}>
            <Field.FieldLabel for="phone">Phone number</Field.FieldLabel>
            <Input
              id="phone"
              class="h-11 px-3 md:text-base"
              name="phone"
              type="tel"
              autocomplete="tel"
              inputmode="tel"
              required
              aria-invalid={invalidField === 'phone' ? true : undefined}
              aria-describedby={invalidField === 'phone' ? errorId('phone') : undefined}
              value={form?.values?.phone ?? ''}
            />
            {@render fieldError('phone')}
          </Field.Field>

          <Field.Field>
            <Field.FieldLabel for="birthdayMonth"
              >Birthday <span class="font-normal text-muted-foreground">(optional)</span
              ></Field.FieldLabel
            >
            <!-- Full-width (wrapper defaults to w-fit), and the Inputs' 44px and
                 16px at every width — 16px also keeps iOS Safari from zooming
                 on focus. Option
                 values are strings so a restored form value (also a string)
                 re-selects correctly after a failed submit. -->
            <div class="grid grid-cols-2 gap-2">
              <NativeSelect.Root
                id="birthdayMonth"
                name="birthdayMonth"
                class="w-full [&>select]:h-11 [&>select]:pl-3 [&>select]:text-base"
                value={form?.values?.birthdayMonth ?? ''}
              >
                <NativeSelect.Option value="">Month</NativeSelect.Option>
                {#each months as month, i (month)}
                  <NativeSelect.Option value={String(i + 1)}>{month}</NativeSelect.Option>
                {/each}
              </NativeSelect.Root>
              <NativeSelect.Root
                name="birthdayDay"
                aria-label="Birthday day"
                class="w-full [&>select]:h-11 [&>select]:pl-3 [&>select]:text-base"
                value={form?.values?.birthdayDay ?? ''}
              >
                <NativeSelect.Option value="">Day</NativeSelect.Option>
                {#each days as day (day)}
                  <NativeSelect.Option value={String(day)}>{day}</NativeSelect.Option>
                {/each}
              </NativeSelect.Root>
            </div>
            <Field.FieldDescription>So we can send you a birthday treat.</Field.FieldDescription>
            {@render fieldError('birthday')}
          </Field.Field>
          <!-- The whole row is the tap target: the label's ::after stretches
               over the padded row, so a thumb that lands on the fine print still
               ticks the box. The privacy link sits above that layer. -->
          <Field.Field
            orientation="horizontal"
            class="relative -mx-3 min-h-11 w-auto rounded-lg p-3"
            data-invalid={consentError || invalidField === 'consent' ? true : undefined}
          >
            <Checkbox
              id="consent"
              name="consent"
              aria-invalid={consentError ? true : undefined}
              aria-describedby={consentError || invalidField === 'consent'
                ? 'consent-error'
                : undefined}
              onCheckedChange={(checked) => {
                if (checked) consentError = false;
              }}
            />
            <Field.FieldContent>
              <Field.FieldLabel
                for="consent"
                class="font-normal after:absolute after:inset-0 after:cursor-pointer after:rounded-lg after:content-['']"
              >
                Yes — send me my welcome gift and occasional offers from {data.restaurant.name} by email
                and text.
              </Field.FieldLabel>
              <!-- Directly under the sentence it is about, before the five
                   lines of compliance text: rendered after them, the error
                   landed 130px below an unmarked box. -->
              {#if consentError}
                <Field.FieldError id="consent-error"
                  >Please tick the box so we can send you your gift.</Field.FieldError
                >
              {:else if invalidField === 'consent' && formMessage}
                <Field.FieldError id="consent-error">{formMessage}</Field.FieldError>
              {/if}
              <Field.FieldDescription>
                Sent by {data.restaurant.name} via CustomersFly. Up to about 4 messages a month. Msg &amp;
                data rates may apply. Reply STOP to opt out, HELP for help. Unsubscribe anytime. See our
                <a class="relative z-10 underline underline-offset-2 hover:text-foreground" href="/privacy"
                  >Privacy Policy</a
                >.
              </Field.FieldDescription>
            </Field.FieldContent>
          </Field.Field>
          {#if data.restaurant.isDemo}
            <Field.Field orientation="horizontal">
              <Checkbox id="lead" name="lead" checked={form?.values?.lead ?? false} />
              <Field.FieldLabel for="lead" class="font-normal">
                I run a restaurant — tell me about CustomersFly.
              </Field.FieldLabel>
            </Field.Field>
          {/if}

          {#if formMessage && !invalidField}
            <Alert.Root variant="destructive">
              <CircleAlertIcon />
              <Alert.Description>{formMessage}</Alert.Description>
            </Alert.Root>
          {/if}

          <!-- The partner code this page was opened from, carried into the
               signup so the guest is credited to it. Only a key the load
               resolved; the action resolves it again (decisions.md §53). -->
          {#if data.via}
            <input type="hidden" name="via" value={data.via} />
          {/if}

          <Button
            type="submit"
            size="guest"
            class="w-full"
            disabled={submitting}
          >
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
