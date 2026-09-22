<script lang="ts">
  import { enhance } from '$app/forms';
  import Seo from '$lib/components/seo.svelte';
  import DemoStepper from '$lib/components/demo/demo-stepper.svelte';
  import GuestPage from '$lib/components/guest/guest-page.svelte';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import { midSentence } from '$lib/offer-text';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Checkbox } from '$lib/components/ui/checkbox';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Field from '$lib/components/ui/field';
  import * as NativeSelect from '$lib/components/ui/native-select';
  import * as Alert from '$lib/components/ui/alert';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CheckIcon from '@lucide/svelte/icons/check';
  import MailIcon from '@lucide/svelte/icons/mail';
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

  let submitting = $state(false);
  let consentError = $state(false);

  // The input a server refusal is about, shown under it and focused. A refusal
  // about the whole signup has no field and stays above the button.
  let invalidField = $derived(form && 'field' in form ? form.field : null);
  let formMessage = $derived(form && 'message' in form ? form.message : null);
  const errorId = (field: string) => `${field}-error`;
  let succeeded = $derived(form && 'status' in form ? form : null);
  // Only for a new signup of the demo restaurant. A real restaurant's guest
  // gets the token by message alone: it is the credential.
  let continueToken = $derived(succeeded && 'token' in succeeded ? succeeded.token : null);

  // Which channels actually delivered; both can fail independently.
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

  // Blanks dropped, as `joinOffers` drops them.
  let welcomeGifts = $derived(
    data.restaurant.offerDescriptions.map((d) => d.trim()).filter(Boolean)
  );

  // The one line under the restaurant's name. Several gifts are a count and
  // the card below names them; a lone gift is named here instead. A guest who
  // came through a friend's link is told whose.
  let opening = $derived(data.invitedBy ? `${data.invitedBy} invited you. Join` : 'Join');
  let intro = $derived(
    welcomeGifts.length > 1
      ? `${opening} the VIP club for free and pick one of ${welcomeGifts.length} welcome gifts.`
      : `${opening} the VIP club for free and get ${midSentence(welcomeGifts[0] ?? 'a welcome gift').replace(/\.+$/, '')}.`
  );

  // The ticket stub on the success panel: the gift, and where it went. Only
  // where something is on its way or waiting. A re-send names no gift: a
  // guest who has picked is re-sent their pick, which this page cannot see.
  let stub = $derived.by(() => {
    if (!succeeded || succeeded.status === 'confirm' || !(anySent || continueToken)) return null;
    const count = welcomeGifts.length;
    const gift =
      succeeded.status !== 'new'
        ? 'Your welcome gift'
        : count > 1
          ? `${count} gifts: pick yours from ${anySent ? 'the message' : 'the page below'}`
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
    <header class="flex flex-col items-center gap-5 text-center">
      <BrandMark
        name={data.restaurant.name}
        logoKey={data.restaurant.logoKey}
        size="xl"
        tone="filled"
        framed={false}
      />
      <p class="font-display text-[2.375rem] text-balance">{data.restaurant.name}</p>
    </header>

    <section class="mt-8 flex flex-col items-center gap-7 text-center">
      <div class="flex flex-col items-center gap-4 px-2">
        <!-- A stamp over the headline: what just happened, before the words say it. -->
        <span
          class="inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1.5 text-[13px] font-bold"
        >
          {#if succeeded.status === 'confirm'}
            <MailIcon class="size-4 text-primary-ink" aria-hidden="true" />
            One more step
          {:else}
            <CheckIcon class="size-4 text-primary-ink" aria-hidden="true" />
            {succeeded.status === 'new' ? "You're on the list" : 'Already on the list'}
          {/if}
        </span>

        {#if succeeded.status === 'new'}
          <h1 class="font-display text-4xl text-balance">
            You're officially a {data.restaurant.name} VIP!
          </h1>
          <p class="text-base leading-normal text-muted-foreground">
            {anySent
              ? `Check ${inbox} for your complimentary gift.`
              : continueToken
                ? 'Your welcome gift is ready below.'
                : "We couldn't send your gift just now. Please try again in a few minutes."}
          </p>
        {:else if succeeded.status === 'confirm'}
          <!-- An unsubscribed address: nothing changes until the emailed link is
               clicked. The reason is left to the email, which reaches the
               address's owner rather than whoever filled the form in. -->
          <h1 class="font-display text-4xl text-balance">Almost there. Check your email</h1>
          <p class="text-base leading-normal text-muted-foreground">
            We've just sent you a message with a confirmation link. Click it to finish joining.
          </p>
        {:else}
          <h1 class="font-display text-4xl text-balance">You're already a VIP</h1>
          <p class="text-base leading-normal text-muted-foreground">
            {anySent
              ? `We've re-sent your offer by ${channel}.`
              : "We couldn't re-send your offer just now. Please try again in a few minutes."}
          </p>
        {/if}
      </div>

      <!-- The gift as the voucher the email carries: a charcoal outline, the
           restaurant's ink as the tab, a tear line, and where it went on the
           stub. An outline, not a fill, so the screen's one lit thing is the tab. -->
      {#if stub}
        <div
          class="w-full overflow-hidden rounded-3xl border-2 border-foreground bg-card text-left"
        >
          <div class="flex flex-col items-start gap-3 px-5 pt-5 pb-6">
            <span
              class="rounded-full bg-primary px-2.5 py-1 text-xs font-bold text-primary-foreground"
            >
              Your gift
            </span>
            <p class="font-display text-[1.75rem] text-balance">{stub.gift}</p>
          </div>
          <p
            class="flex items-center gap-2.5 border-t-2 border-dashed border-foreground px-5 py-3.5 text-sm text-muted-foreground"
          >
            <SendIcon class="size-4 shrink-0 text-primary-ink" aria-hidden="true" />
            {stub.where}
          </p>
        </div>
      {/if}

      <div class="flex w-full flex-col items-center gap-3">
        {#if continueToken}
          {#if !anySent}
            <p class="text-sm text-muted-foreground">
              We couldn't send it just now. No problem, your offer is saved and waiting right here.
            </p>
          {:else if data.restaurant.isDemo}
            <p class="text-sm text-muted-foreground">
              In real life your guest opens the message on their phone. To keep the demo moving,
              continue right here.
            </p>
          {/if}
          <!-- The same tracked link the message carries. An outline door: the
               gift block above it is the screen's one filled thing. -->
          <Button
            href="/go/{continueToken}"
            size="guest"
            variant="outline"
            class="w-full border-2 border-primary bg-transparent text-primary-ink hover:bg-primary/10"
          >
            Open your gift
            <ArrowRightIcon />
          </Button>
          {#if data.restaurant.isDemo}
            <!-- Without this the demo's second beat is only reachable from the hub. -->
            <a
              href="/demo/messages"
              class="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              Or read the message it came in
            </a>
          {/if}
        {:else if succeeded.status === 'resent' && anySent}
          <p class="text-sm text-muted-foreground">
            We just sent it to {inbox}. Open it to view your offer.
          </p>
        {:else if data.restaurant.isDemo}
          <Button
            href="/demo/dashboard"
            size="guest"
            variant="outline"
            class="w-full border-2 border-primary bg-transparent text-primary-ink hover:bg-primary/10"
          >
            See the owner dashboard
            <ArrowRightIcon />
          </Button>
        {/if}
      </div>
    </section>
  {:else}
    <header class="flex flex-col items-center gap-5 text-center">
      <BrandMark
        name={data.restaurant.name}
        logoKey={data.restaurant.logoKey}
        size="xl"
        tone="filled"
        framed={false}
      />
      <h1 class="font-display text-[2.375rem] text-balance">
        {data.restaurant.name}
      </h1>
    </header>

    <p class="mt-5 px-3 text-center text-[17px] leading-[1.5] text-balance">{intro}</p>

    {#if welcomeGifts.length > 1}
      <!-- The gifts as a printed list: an ink numeral against the card title. -->
      <ul class="paper-card mt-7 overflow-hidden">
        {#each welcomeGifts as description, index (index)}
          <li
            class={[
              'grid grid-cols-[2rem_minmax(0,1fr)] items-center gap-2.5 px-4 py-3',
              index > 0 && 'border-t border-border'
            ]}
          >
            <span class="font-display text-xl text-primary-ink" aria-hidden="true">{index + 1}</span
            >
            <span class="text-[17px] leading-snug font-bold -tracking-[0.01em]">{description}</span>
          </li>
        {/each}
        <li class="border-t border-border px-4 pt-2.5 pb-3 text-[13px] text-muted-foreground">
          Plus the occasional treat, only for VIPs.
        </li>
      </ul>
    {:else}
      <p class="mt-3 text-center text-[13px] text-muted-foreground">
        Plus the occasional treat, only for VIPs.
      </p>
    {/if}

    <section class="mt-7">
      <form
        method="post"
        use:enhance={({ formData, cancel }) => {
          // Not native `required`: the browser would anchor its bubble to the
          // visually-hidden input, which reads as a dead submit button.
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
              class="h-12 rounded-[0.875rem] border-2 border-input bg-card px-3.5 text-base md:text-base"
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
              class="h-12 rounded-[0.875rem] border-2 border-input bg-card px-3.5 text-base md:text-base"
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
              class="h-12 rounded-[0.875rem] border-2 border-input bg-card px-3.5 text-base md:text-base"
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
            <!-- 16px text keeps iOS Safari from zooming on focus. Option values
                 are strings so a restored form value re-selects after a failed
                 submit. -->
            <div class="grid grid-cols-2 gap-2">
              <NativeSelect.Root
                id="birthdayMonth"
                name="birthdayMonth"
                class="w-full [&>select]:h-12 [&>select]:rounded-[0.875rem] [&>select]:border-2 [&>select]:border-input [&>select]:bg-card [&>select]:pl-3.5 [&>select]:text-base"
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
                class="w-full [&>select]:h-12 [&>select]:rounded-[0.875rem] [&>select]:border-2 [&>select]:border-input [&>select]:bg-card [&>select]:pl-3.5 [&>select]:text-base"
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
               over it. The privacy link sits above that layer. -->
          <Field.Field
            orientation="horizontal"
            class="relative min-h-12 w-auto gap-3 rounded-[0.875rem] bg-secondary p-3.5"
            data-invalid={consentError || invalidField === 'consent' ? true : undefined}
          >
            <Checkbox
              id="consent"
              name="consent"
              class="size-6 rounded-[6px] border-2"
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
                class="font-normal after:absolute after:inset-0 after:cursor-pointer after:rounded-[0.875rem] after:content-['']"
              >
                Yes, send me my welcome gift and occasional offers from {data.restaurant.name} by email
                and text.
              </Field.FieldLabel>
              <!-- Before the compliance text, or the error lands 130px below the box. -->
              {#if consentError}
                <Field.FieldError id="consent-error"
                  >Please tick the box so we can send you your gift.</Field.FieldError
                >
              {:else if invalidField === 'consent' && formMessage}
                <Field.FieldError id="consent-error">{formMessage}</Field.FieldError>
              {/if}
              <Field.FieldDescription class="text-[11.5px] leading-[1.45]">
                Sent by {data.restaurant.name} via CustomersFly. Up to about 6 messages a month. Msg &amp;
                data rates may apply. Reply STOP to opt out, HELP for help. Unsubscribe anytime. See our
                <a
                  class="relative z-10 underline underline-offset-2 hover:text-foreground"
                  href="/privacy">Privacy Policy</a
                >.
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

          {#if formMessage && !invalidField}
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

          <Button type="submit" size="guest" class="w-full" disabled={submitting}>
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
