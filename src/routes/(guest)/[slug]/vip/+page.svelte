<script lang="ts">
  import { tick } from 'svelte';
  import { brand } from '#lib/brand.js';
  import Seo from '#lib/components/seo.svelte';
  import GuestPage from '#lib/components/guest/guest-page.svelte';
  import Masthead from '#lib/components/guest/masthead.svelte';
  import Ticket from '#lib/components/guest/ticket.svelte';
  import Stamp from '#lib/components/guest/stamp.svelte';
  import DemoStepper from '#lib/components/demo/demo-stepper.svelte';
  import { offerPath } from '#lib/guest-links.js';
  import { numberWord } from '#lib/offer-text.js';
  import { stepHref } from '#lib/components/demo/steps.js';
  import { signupSchema } from '#lib/signup.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import { Input } from '#lib/components/ui/input/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import * as Field from '#lib/components/ui/field/index.js';
  import * as NativeSelect from '#lib/components/ui/native-select/index.js';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import { ErrorSummary } from '#lib/components/ui/error-summary/index.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CheckIcon from '@lucide/svelte/icons/check';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import SendIcon from '@lucide/svelte/icons/send';
  import { signUp } from './signup.remote';

  let { data } = $props();

  const MONTHS = [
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
    'December',
  ];
  const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);
  // Printed on the gift ticket's stub.
  const TREAT = 'Plus the occasional treat, only for VIPs.';

  // The browser runs the server's own schema first, so every problem shows at once without a
  // round trip; the server runs it again and has the last word.
  let signup = $derived(signUp.for(data.restaurant.slug).preflight(signupSchema));
  let fields = $derived(signup.fields);

  /** The fields that can be refused, in page order, as `[field, control id]`. */
  const CHECKED = [
    ['name', 'name'],
    ['email', 'email'],
    ['phone', 'phone'],
    ['birthdayMonth', 'birthdayMonth'],
    ['consent', 'consent'],
  ] as const;
  type Checked = (typeof CHECKED)[number][0];

  const errorOf = (field: Checked) => fields[field].issues()?.[0]?.message ?? null;
  // `true` or absent, as `data-invalid` wants it.
  const invalid = (field: Checked) => (errorOf(field) ? true : undefined);
  // Each control names its error by id itself: the Field's own wiring runs only once the page
  // has hydrated, and this form also works as a plain POST.
  const describedBy = (field: Checked) => (errorOf(field) ? `${field}-error` : undefined);

  let summary = $derived(
    CHECKED.flatMap(([field, id]) => {
      const message = errorOf(field);
      return message ? [[id, message] as const] : [];
    }),
  );
  // A refusal about the whole signup (a cap, a double submit) has an empty path.
  let refusal = $derived(
    fields.allIssues()?.find((issue) => issue.path.length === 0)?.message ?? null,
  );

  let resultHeading = $state<HTMLElement | null>(null);
  let summaryElement = $state<HTMLElement | null>(null);

  /** One problem: its field takes focus. Several: the summary does. */
  function focusProblem() {
    if (summary.length > 1) summaryElement?.focus();
    else if (summary.length === 1) document.getElementById(summary[0][0])?.focus();
  }

  let outcome = $derived(signup.result ?? null);
  let emailSent = $derived(outcome?.emailSent ?? false);
  let smsSent = $derived(outcome && 'smsSent' in outcome ? outcome.smsSent : false);
  let anySent = $derived(emailSent || smsSent);
  // Only for a new signup of the demo restaurant. A real guest gets the token by message alone:
  // it is the credential.
  let token = $derived(outcome && 'token' in outcome ? outcome.token : null);
  let inbox = $derived(
    emailSent && smsSent ? 'your phone and email' : smsSent ? 'your phone' : 'your email',
  );

  // The one line under the restaurant's name; the ticket below names the gifts. A guest who came
  // through a friend's link is told whose.
  let opening = $derived(data.invitedBy ? `${data.invitedBy} invited you. Join` : 'Join');
  let intro = $derived(
    data.gifts.length > 1
      ? `${opening} the VIP club for free and pick one of ${numberWord(data.gifts.length)} welcome gifts.`
      : `${opening} the VIP club for free and get a welcome gift.`,
  );

  let headline = $derived(
    outcome?.status === 'new'
      ? 'You’re on the list'
      : outcome?.status === 'confirm'
        ? emailSent
          ? 'Almost there. Check your email'
          : 'Almost there'
        : 'You’re already on the list',
  );
  let note = $derived.by(() => {
    if (!outcome) return null;
    // An unsubscribed address: nothing changes until the emailed link is followed. The reason
    // is left to the email, which reaches the address's owner rather than whoever typed it.
    if (outcome.status === 'confirm') {
      return emailSent
        ? 'We’ve just sent you a message with a confirmation link. Click it to finish joining.'
        : 'We couldn’t send your confirmation link just now. Please try again in a few minutes.';
    }
    if (anySent) return null;
    if (outcome.status === 'new') {
      return token
        ? 'We couldn’t send your welcome just now. The next page shows it as it would arrive.'
        : 'We couldn’t send your gift just now. Please try again in a few minutes.';
    }
    return 'We couldn’t re-send your gift just now. Please try again in a few minutes.';
  });

  // The gift as the ticket the email carries, and where it went. A re-send names no gift: a
  // guest who has picked is re-sent their pick, which this page cannot see.
  let receipt = $derived.by(() => {
    if (!outcome || outcome.status === 'confirm' || !(anySent || token)) return null;
    const count = data.gifts.length;
    const resent = outcome.status !== 'new';
    return {
      label: resent ? 'Sent again' : count > 1 ? 'Your welcome gifts' : 'Your welcome gift',
      gift: resent
        ? 'Your welcome gift'
        : count > 1
          ? `A choice of ${numberWord(count)} gifts`
          : (data.gifts[0] ?? 'Your welcome gift'),
      where: anySent ? `On its way to ${inbox}` : 'Saved and waiting below',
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

{#snippet fieldError(field: Checked)}
  {#if errorOf(field)}
    <Field.Error id="{field}-error">{errorOf(field)}</Field.Error>
  {/if}
{/snippet}

<!-- The demo walkthrough passes its stepper here (`stepper` on GuestPage). -->
<GuestPage accent={data.restaurant.accent}>
  {#snippet stepper()}
    {#if data.restaurant.isDemo}
      <DemoStepper current="join" done={token ? 1 : 0} {token} next={Boolean(token)} tone="paper" />
    {/if}
  {/snippet}

  {#if data.restaurant.isDemo && !outcome}
    <p class="mb-6 text-center text-sm text-muted-foreground">
      This is what your guests see after scanning the table QR code.
    </p>
  {/if}

  <!-- The name heads the form; after it, the result's own headline does, and the name steps
       down so it is printed once at size. -->
  <Masthead
    name={data.restaurant.name}
    logoKey={data.restaurant.logoKey}
    heading={!outcome}
    size={outcome ? 'sm' : 'lg'}
  />

  {#if outcome}
    <section class="mt-6 flex flex-col items-center gap-6 text-center">
      <div class="flex flex-col items-center gap-3 px-2">
        <!-- Focused when the result arrives, so it is read out and a keyboard starts here. -->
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

      <!-- Only the demo hands back a token. Its next step is the welcome, as the stepper says;
           the gift stays a tap away for a visitor who wants it first. -->
      {#if token}
        <div class="flex w-full flex-col items-center gap-3">
          {#if anySent}
            <p class="text-sm text-pretty text-muted-foreground">
              In real life your guest reads the welcome on their phone. Here, read it on the next
              page, then open the gift from there.
            </p>
          {/if}
          <Button href={stepHref('welcome', token)} size="guest" class="w-full">
            Read your welcome
            <ArrowRightIcon data-icon="inline-end" />
          </Button>
          <!-- The same link the message carries. Not preloaded: opening it can stamp a click. -->
          <Button
            href={offerPath(token)}
            size="guest"
            variant="guest-outline"
            class="w-full"
            data-sveltekit-preload-data={false}
          >
            Open your gift now
          </Button>
        </div>
      {/if}
    </section>
  {:else}
    <p class="mt-5 px-3 text-center text-lede leading-[1.5] text-balance">{intro}</p>

    <!-- What the guest gets, printed as the ticket the email and the gift page carry, before
         the fields they give for it. -->
    {#if data.gifts.length > 0}
      <Ticket class="mt-6">
        {#if data.gifts.length > 1}
          <ol class="-my-2">
            {#each data.gifts as description, index (index)}
              <li
                class={[
                  'grid grid-cols-[1.75rem_minmax(0,1fr)] items-baseline gap-2 py-2.5',
                  index > 0 && 'border-t border-border',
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
            {data.gifts[0]}
          </p>
        {/if}
        {#snippet stub()}
          <p class="text-caption leading-snug text-muted-foreground">{TREAT}</p>
        {/snippet}
      </Ticket>
    {/if}

    <section class="mt-8">
      <!-- `novalidate`: every field is checked at once and each problem said under its field in
           one voice, rather than the browser's bubbles one at a time. -->
      <form
        {...signup.enhance(async ({ submit }) => {
          const ok = await submit();
          await tick();
          if (ok) resultHeading?.focus();
          else focusProblem();
        })}
        oninput={() => {
          // Once problems are showing, each clears as it is fixed; none appear before a submit.
          if (summary.length) void signup.validate({ preflightOnly: true });
        }}
        onsubmit={() => {
          // A refusal found before sending never reaches the callback above. By the next task
          // the check has run: nothing pending means it refused.
          setTimeout(() => {
            if (!signup.pending) focusProblem();
          });
        }}
        novalidate
      >
        <input {...fields.slug.as('hidden', data.restaurant.slug)} />
        <!-- The partner and the friend this page was opened through; the form resolves both again. -->
        {#if data.via}
          <input {...fields.via.as('hidden', data.via)} />
        {/if}
        {#if data.ref}
          <input {...fields.ref.as('hidden', data.ref)} />
        {/if}

        <Field.Group>
          <ErrorSummary errors={summary} bind:ref={summaryElement} />

          <Field.Field data-invalid={invalid('name')}>
            <Field.Label for="name">Full name</Field.Label>
            <!-- White on the cream paper, as the printed card is. -->
            <Input
              {...fields.name.as('text')}
              id="name"
              class="bg-card md:text-base"
              autocomplete="name"
              autocapitalize="words"
              enterkeyhint="next"
              required
              aria-describedby={describedBy('name')}
            />
            {@render fieldError('name')}
          </Field.Field>

          <Field.Field data-invalid={invalid('email')}>
            <Field.Label for="email">Email</Field.Label>
            <Input
              {...fields.email.as('email')}
              id="email"
              class="bg-card md:text-base"
              autocomplete="email"
              autocapitalize="none"
              spellcheck={false}
              enterkeyhint="next"
              required
              aria-describedby={describedBy('email')}
            />
            {@render fieldError('email')}
          </Field.Field>

          <Field.Field data-invalid={invalid('phone')}>
            <Field.Label for="phone">Phone number</Field.Label>
            <Input
              {...fields.phone.as('tel')}
              id="phone"
              class="bg-card md:text-base"
              autocomplete="tel"
              inputmode="tel"
              enterkeyhint="next"
              required
              aria-describedby={describedBy('phone')}
            />
            {@render fieldError('phone')}
          </Field.Field>

          <Field.Field data-invalid={invalid('birthdayMonth')}>
            <!-- The reason is the label: one line instead of a label and a hint. -->
            <Field.Label for="birthdayMonth">
              Birthday treat <span class="font-normal text-muted-foreground">(optional)</span>
            </Field.Label>
            <div class="grid grid-cols-2 gap-2">
              <NativeSelect.Root
                {...fields.birthdayMonth.as('select')}
                id="birthdayMonth"
                aria-label="Birthday treat (optional), month"
                autocomplete="bday-month"
                size="lg"
                class="w-full [&>select]:bg-card"
                aria-describedby={describedBy('birthdayMonth')}
              >
                <NativeSelect.Option value="">Month</NativeSelect.Option>
                {#each MONTHS as month, i (month)}
                  <NativeSelect.Option value={String(i + 1)}>{month}</NativeSelect.Option>
                {/each}
              </NativeSelect.Root>
              <NativeSelect.Root
                {...fields.birthdayDay.as('select')}
                aria-label="Birthday treat, day"
                autocomplete="bday-day"
                size="lg"
                class="w-full [&>select]:bg-card"
                aria-invalid={invalid('birthdayMonth')}
                aria-describedby={describedBy('birthdayMonth')}
              >
                <NativeSelect.Option value="">Day</NativeSelect.Option>
                {#each DAYS as day (day)}
                  <NativeSelect.Option value={String(day)}>{day}</NativeSelect.Option>
                {/each}
              </NativeSelect.Root>
            </div>
            {@render fieldError('birthdayMonth')}
          </Field.Field>

          <!-- A native checkbox, so the tick works before scripts load (or never do). The whole
               row is the tap target: the label's ::after stretches over it, and the privacy link
               sits above that layer. Invalid, only the row's edge and the message turn red. -->
          <Field.Field
            orientation="horizontal"
            class="relative min-h-12 w-auto gap-3 rounded-xl border-2 border-transparent bg-secondary p-3 data-invalid:border-destructive"
            data-invalid={invalid('consent')}
          >
            <span class="relative grid size-6 shrink-0 place-items-center">
              <input
                {...fields.consent.as('checkbox')}
                id="consent"
                class="peer size-6 appearance-none rounded-[6px] border-2 border-input bg-card transition-colors checked:border-primary checked:bg-primary aria-invalid:border-destructive"
                aria-describedby={describedBy('consent')}
              />
              <CheckIcon
                class="pointer-events-none absolute size-4 text-primary-foreground opacity-0 peer-checked:opacity-100"
                aria-hidden="true"
              />
            </span>
            <Field.Content>
              <Field.Label
                for="consent"
                class="font-normal after:absolute after:inset-0 after:cursor-pointer after:rounded-xl after:content-['']"
              >
                Yes, send me my welcome gift and occasional offers from {data.restaurant.name} by
                email and text.
              </Field.Label>
              <!-- Before the compliance text, or the error lands far below the box. -->
              {@render fieldError('consent')}
              <Field.Description class="text-caption leading-[1.45]">
                Sent by {data.restaurant.name} via {brand.name}. Up to about 6 messages a month. Msg
                &amp; data rates may apply. Reply STOP to opt out, HELP for help. Unsubscribe
                anytime. See our
                <a
                  class="relative z-10 underline underline-offset-2 hover:text-foreground"
                  href="/privacy"
                >
                  Privacy Policy
                </a>.
              </Field.Description>
            </Field.Content>
          </Field.Field>

          {#if refusal}
            <Alert.Root variant="destructive">
              <CircleAlertIcon />
              <Alert.Description>{refusal}</Alert.Description>
            </Alert.Root>
          {/if}

          <Button type="submit" size="guest" class="w-full" pending={signup.pending > 0}>
            {#if signup.pending > 0}<Spinner />{/if}
            Join the club
          </Button>
        </Field.Group>
      </form>
    </section>
  {/if}
</GuestPage>
