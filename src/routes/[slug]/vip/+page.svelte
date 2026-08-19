<script lang="ts">
  import { enhance } from '$app/forms';
  import Seo from '$lib/components/seo.svelte';
  import DemoStepper from '$lib/components/demo/demo-stepper.svelte';
  import { Button } from '$lib/components/ui/button';
  import { Input } from '$lib/components/ui/input';
  import { Checkbox } from '$lib/components/ui/checkbox';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Field from '$lib/components/ui/field';
  import * as NativeSelect from '$lib/components/ui/native-select';
  import * as Alert from '$lib/components/ui/alert';
  import * as Card from '$lib/components/ui/card';
  import { monogramLetter } from '$lib/monogram';
  import MailCheckIcon from '@lucide/svelte/icons/mail-check';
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
  let succeeded = $derived(form && 'status' in form ? form : null);
  // Only present for a genuinely new signup; existing emails get no token.
  let continueToken = $derived(succeeded && 'token' in succeeded ? succeeded.token : null);

  // Which channels actually delivered. Both can fail independently and neither
  // is fatal, so every line of the confirmation card reads from these rather
  // than assuming email — the 'already' status carries neither flag.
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
</script>

<Seo
  title="{data.restaurant.name} VIP Club"
  description="Join the {data.restaurant.name} VIP list and get a welcome gift on your next visit."
/>

{#if data.restaurant.isDemo}
  <DemoStepper step={1} />
{/if}

<div class="flex flex-1 flex-col items-center px-4 py-10 sm:py-14">
  <div class="w-full max-w-md">
    {#if data.restaurant.isDemo && !succeeded}
      <p class="mb-4 text-center text-sm text-muted-foreground">
        This is what your guests see after scanning the table QR code.
      </p>
    {/if}

    {#if succeeded}
      <Card.Root class="text-center">
        <Card.Header>
          <div
            class="mx-auto mb-2 flex size-12 items-center justify-center rounded-full bg-primary/15 text-primary-ink"
          >
            <MailCheckIcon class="size-6" />
          </div>
          {#if succeeded.status === 'new'}
            <Card.Title class="text-2xl">You're officially a {data.restaurant.name} VIP!</Card.Title
            >
            <Card.Description class="text-base">
              {anySent
                ? `Check ${inbox} for your complimentary gift.`
                : 'Your welcome gift is ready below.'}
            </Card.Description>
          {:else if succeeded.status === 'confirm'}
            <!-- This address had unsubscribed, so nothing has been changed yet
                 and only the confirmation link can change it. The reason is
                 left to the email: it reaches the address's owner, and this
                 screen reaches whoever filled the form in. -->
            <Card.Title class="text-2xl">Almost there — check your email</Card.Title>
            <Card.Description class="text-base">
              We've just sent you a message with a confirmation link. Click it to finish joining.
            </Card.Description>
          {:else if succeeded.status === 'resent'}
            <Card.Title class="text-2xl">You're already a VIP</Card.Title>
            <Card.Description class="text-base">
              {anySent
                ? `We've re-sent your offer by ${channel}.`
                : "We couldn't re-send your offer just now — please try again in a few minutes."}
            </Card.Description>
          {:else}
            <Card.Title class="text-2xl">You're already a VIP</Card.Title>
            <Card.Description class="text-base">
              Your welcome offer has already been used or has expired — but we'll keep you posted on
              what's next.
            </Card.Description>
          {/if}
        </Card.Header>
        <Card.Content class="flex flex-col items-center gap-3">
          {#if continueToken}
            {#if !anySent}
              <p class="text-sm text-muted-foreground">
                We couldn't send it just now — no problem, your offer is saved and waiting right
                here.
              </p>
            {:else if data.restaurant.isDemo}
              <p class="text-sm text-muted-foreground">
                In real life your guest opens the message on their phone — to keep the demo moving,
                continue right here.
              </p>
            {/if}
            <Button href="/offer/{continueToken}" size="lg" class="rounded-full">
              Continue to your offer
              <ArrowRightIcon />
            </Button>
          {:else if succeeded.status === 'resent' && anySent}
            <p class="text-sm text-muted-foreground">
              We just sent it to {inbox} — open it to view your offer.
            </p>
          {:else if data.restaurant.isDemo}
            <Button href="/demo/dashboard" size="lg" variant="outline" class="rounded-full">
              See the owner dashboard
              <ArrowRightIcon />
            </Button>
          {/if}
        </Card.Content>
      </Card.Root>
    {:else}
      <Card.Root>
        <Card.Header class="text-center">
          {#if data.restaurant.logoKey}
            <img
              src="/logos/{data.restaurant.logoKey}"
              alt="{data.restaurant.name} logo"
              class="mx-auto mb-2 size-12 rounded-full object-cover"
            />
          {:else}
            <!-- The same initial badge the restaurant's emails open with, so
                 the owner is promised one fallback and gets one. -->
            <div
              class="mx-auto mb-2 flex size-12 items-center justify-center rounded-full bg-primary/15 font-display text-xl font-bold text-primary-ink"
              aria-hidden="true"
            >
              {monogramLetter(data.restaurant.name)}
            </div>
          {/if}
          <Card.Title class="font-display text-3xl">{data.restaurant.name}</Card.Title>
          <Card.Description class="text-base">
            Join the VIP club and get <span class="font-semibold text-foreground"
              >{data.restaurant.offerDescription.toLowerCase()}</span
            > — plus the occasional treat, only for VIPs.
          </Card.Description>
        </Card.Header>
        <Card.Content>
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
              return async ({ update }) => {
                submitting = false;
                await update();
              };
            }}
          >
            <Field.FieldGroup>
              <Field.Field>
                <Field.FieldLabel for="firstName">First name</Field.FieldLabel>
                <Input
                  id="firstName"
                  name="firstName"
                  autocomplete="given-name"
                  required
                  value={form?.values?.firstName ?? ''}
                />
              </Field.Field>
              <Field.Field>
                <Field.FieldLabel for="email">Email</Field.FieldLabel>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  autocomplete="email"
                  required
                  value={form?.values?.email ?? ''}
                />
              </Field.Field>
              <Field.Field>
                <Field.FieldLabel for="phone">Phone number</Field.FieldLabel>
                <Input
                  id="phone"
                  name="phone"
                  type="tel"
                  autocomplete="tel"
                  inputmode="tel"
                  required
                  value={form?.values?.phone ?? ''}
                />
              </Field.Field>
              <Field.Field>
                <Field.FieldLabel for="birthdayMonth"
                  >Birthday <span class="font-normal text-muted-foreground">(optional)</span
                  ></Field.FieldLabel
                >
                <!-- Full-width (wrapper defaults to w-fit) and 16px on mobile so
								     iOS Safari doesn't zoom on focus, matching the Input. Option
								     values are strings so a restored form value (also a string)
								     re-selects correctly after a failed submit. -->
                <div class="grid grid-cols-2 gap-2">
                  <NativeSelect.Root
                    id="birthdayMonth"
                    name="birthdayMonth"
                    class="w-full [&>select]:text-base md:[&>select]:text-sm"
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
                    class="w-full [&>select]:text-base md:[&>select]:text-sm"
                    value={form?.values?.birthdayDay ?? ''}
                  >
                    <NativeSelect.Option value="">Day</NativeSelect.Option>
                    {#each days as day (day)}
                      <NativeSelect.Option value={String(day)}>{day}</NativeSelect.Option>
                    {/each}
                  </NativeSelect.Root>
                </div>
                <Field.FieldDescription>So we can send you a birthday treat.</Field.FieldDescription
                >
              </Field.Field>
              <Field.Field orientation="horizontal" data-invalid={consentError ? true : undefined}>
                <Checkbox
                  id="consent"
                  name="consent"
                  aria-invalid={consentError ? true : undefined}
                  onCheckedChange={(checked) => {
                    if (checked) consentError = false;
                  }}
                />
                <Field.FieldContent>
                  <Field.FieldLabel for="consent" class="font-normal">
                    Yes — send me my welcome gift and occasional offers from {data.restaurant.name} by
                    email and text.
                  </Field.FieldLabel>
                  <Field.FieldDescription>
                    Sent by {data.restaurant.name} via CustomersFly. Up to about 4 messages a month.
                    Msg &amp; data rates may apply. Reply STOP to opt out, HELP for help.
                    Unsubscribe anytime. See our
                    <a class="underline underline-offset-2 hover:text-foreground" href="/privacy"
                      >Privacy Policy</a
                    >.
                  </Field.FieldDescription>
                  {#if consentError}
                    <Field.FieldError>
                      Please tick the box so we can send you your gift.
                    </Field.FieldError>
                  {/if}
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

              {#if form?.message}
                <Alert.Root variant="destructive">
                  <CircleAlertIcon />
                  <Alert.Description>{form.message}</Alert.Description>
                </Alert.Root>
              {/if}

              <Button type="submit" size="lg" class="w-full rounded-full" disabled={submitting}>
                {#if submitting}
                  <Spinner />
                {/if}
                Join the club
              </Button>
            </Field.FieldGroup>
          </form>
        </Card.Content>
      </Card.Root>
    {/if}

    <p class="mt-6 text-center text-xs text-muted-foreground">
      Powered by <a href="/" class="font-medium underline-offset-2 hover:underline">CustomersFly</a>
    </p>
  </div>
</div>
