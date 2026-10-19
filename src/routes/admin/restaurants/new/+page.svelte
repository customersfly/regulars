<script lang="ts">
  import { flushSync, tick } from 'svelte';
  import { toast } from 'svelte-sonner';
  import { page } from '$app/state';
  import { rail } from '#lib/actions/rail.js';
  import Seo from '#lib/components/seo.svelte';
  import RestaurantFields, {
    type RestaurantFieldErrors,
    type RestaurantFieldId,
    type RestaurantSectionId
  } from '#lib/components/admin/restaurant-fields.svelte';
  import SignupPreview from '#lib/components/admin/signup-preview.svelte';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import { ErrorSummary } from '#lib/components/ui/error-summary/index.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import * as Field from '#lib/components/ui/field/index.js';
  import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CheckIcon from '@lucide/svelte/icons/check';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import { signupPath } from '#lib/guest-links.js';
  import { modeOf, redeemsOnline } from '#lib/redemption.js';
  import { SLUG_MAX_LENGTH } from '#lib/slugify.js';
  import { EMAIL_RE, PROMO_CODE_RE, SLUG_MIN_LENGTH, SLUG_RE } from '#lib/input-shapes.js';
  import { createRestaurant } from './create.remote';
  import type { PageData } from './$types';

  /**
   * Onboarding a restaurant in three steps of one form. Every step stays
   * mounted and is only `hidden`: a file input's selection does not survive
   * unmounting, and one POST carries the logo with everything else. The form is
   * `novalidate`: Continue checks its step and Create checks all three against
   * the rules below, and a failure puts our own message under each field and a
   * summary (from two problems up), focused, at the top of the step. The server
   * checks everything again, and what it refuses lands the same way.
   */
  let { data }: { data: PageData } = $props();

  // The four field groups, gathered into three steps. One sentence each: the
  // why is the handbook's "Create the restaurant" step, linked from the lede.
  let steps: readonly {
    label: string;
    title: string;
    blurb: string;
    sections: RestaurantSectionId[];
  }[] = $derived([
    {
      label: 'Restaurant',
      title: 'Which restaurant is this?',
      blurb: data.placesEnabled
        ? 'Find it on Google to fill in the rest, then check each field.'
        : 'The name guests see, the signup URL and the timezone.',
      sections: ['identity']
    },
    {
      label: 'Welcome offer',
      title: 'What does a new VIP get?',
      blurb: 'The gift a guest gets the moment they sign up, and where its link takes them.',
      sections: ['offer']
    },
    {
      label: 'Brand & contact',
      title: 'Logo, replies and reviews',
      blurb:
        'All optional. The owner can change the logo and reply-to in Settings; the review link lives on this restaurant’s page.',
      sections: ['brand', 'contact']
    }
  ]);

  let step = $state(0);
  // The furthest step reached: the pills up to it can be clicked, the rest wait.
  let reached = $state(0);
  // Which steps have been checked, so a message never appears before its step was tried.
  let checked = $state([false, false, false]);
  let submitting = $derived(createRestaurant.pending > 0);
  let logoFile = $state<File | null>(null);
  let heading = $state<HTMLElement | null>(null);
  let summary = $state<HTMLElement | null>(null);
  let refusal = $state<HTMLElement | null>(null);

  // A refused submit re-renders without resetting, so nothing is echoed back.
  let values = $state({
    name: '',
    slug: '',
    offerDescription: '',
    welcomePromoCode: '',
    redemption: 'online',
    orderingUrl: '',
    timezone: 'America/New_York',
    contactEmail: '',
    googleReviewUrl: '',
    googlePlaceId: '',
    address: ''
  });

  // The server's own rules, repeated so the message lands before a round trip.
  // Only the shape: the reserved slugs and a taken one come back from the server.
  const LOGO_MAX_BYTES = 2 * 1024 * 1024;

  function isHttpUrl(value: string): boolean {
    try {
      const url = new URL(value);
      return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
      return false;
    }
  }

  /** Each section's fields, in the order they appear. */
  const SECTION_FIELDS: Record<RestaurantSectionId, readonly RestaurantFieldId[]> = {
    identity: ['name', 'slug', 'timezone', 'address'],
    offer: ['redemption', 'orderingUrl', 'offerDescription', 'welcomePromoCode'],
    brand: ['logo'],
    contact: ['contactEmail', 'googleReviewUrl']
  };
  let stepFields = $derived(steps.map((s) => s.sections.flatMap((id) => SECTION_FIELDS[id])));

  const isFieldId = (key: unknown): key is RestaurantFieldId =>
    Object.values(SECTION_FIELDS).some((ids) => ids.includes(key as RestaurantFieldId));

  /** What a field holds now, to compare with what was sent. */
  const current = (id: RestaurantFieldId) =>
    id === 'logo' ? logoFile : values[id as keyof typeof values];

  // What the server last refused, by field, and what it was sent: a message
  // stays by its field until that field changes (a reserved or taken slug,
  // which only the server knows). A refusal of the request as a whole is `refusalMessage`.
  let refused = $state.raw<{
    sent: Partial<Record<RestaurantFieldId, unknown>>;
    issues: [RestaurantFieldId, string][];
  } | null>(null);
  let refusalMessage = $state<string | null>(null);

  /** Each step's problems, in the order its fields appear. */
  function problemsOf(index: number): [RestaurantFieldId, string][] {
    const out: [RestaurantFieldId, string][] = [];
    if (index === 0) {
      const slug = values.slug.trim().toLowerCase();
      if (!values.name.trim()) out.push(['name', 'Enter the restaurant’s name.']);
      if (!slug) out.push(['slug', 'Enter a signup URL.']);
      else if (
        slug.length < SLUG_MIN_LENGTH ||
        slug.length > SLUG_MAX_LENGTH ||
        !SLUG_RE.test(slug)
      ) {
        out.push([
          'slug',
          `Use 2 to ${SLUG_MAX_LENGTH} lowercase letters, numbers and single hyphens.`
        ]);
      }
      if (!values.timezone.trim()) {
        out.push(['timezone', 'Enter a timezone, such as America/New_York.']);
      }
    } else if (index === 1) {
      const ordering = values.orderingUrl.trim();
      if (!ordering && redeemsOnline(modeOf(values.redemption))) {
        out.push(['orderingUrl', 'Enter the ordering site’s address.']);
      } else if (ordering && !isHttpUrl(ordering)) {
        out.push(['orderingUrl', 'Enter the full address, with https:// at the start.']);
      }
      if (!values.offerDescription.trim()) {
        out.push(['offerDescription', 'Describe the welcome offer.']);
      }
      const promo = values.welcomePromoCode.trim().toUpperCase();
      if (promo && !PROMO_CODE_RE.test(promo)) {
        out.push([
          'welcomePromoCode',
          'Use 2 to 16 letters, numbers or dashes, or leave it empty.'
        ]);
      }
    } else {
      if (logoFile && logoFile.size > LOGO_MAX_BYTES) {
        out.push(['logo', 'Choose a logo of 2 MB or less.']);
      }
      const email = values.contactEmail.trim();
      if (email && !EMAIL_RE.test(email)) {
        out.push(['contactEmail', 'Enter an email address, such as hello@restaurant.com.']);
      }
      const review = values.googleReviewUrl.trim();
      if (review && !isHttpUrl(review)) {
        out.push(['googleReviewUrl', 'Enter the full review link, with https:// at the start.']);
      }
    }
    // Our own message first; the server's where we found nothing and the field is as it was sent.
    const order = stepFields[index];
    for (const [id, message] of refused?.issues ?? []) {
      if (!order.includes(id) || out.some(([found]) => found === id)) continue;
      if (current(id) === refused?.sent[id]) out.push([id, message]);
    }
    return out.sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));
  }

  // Live once a step has been tried: a fixed field's message goes as it is fixed.
  let problems = $derived(steps.map((_, i) => (checked[i] ? problemsOf(i) : [])));
  let errors: RestaurantFieldErrors = $derived(Object.fromEntries(problems.flat()));
  // Whether a step has what the server insists on, for the pills' check marks.
  let done = $derived(steps.map((_, i) => problemsOf(i).length === 0));

  /**
   * Shows a step's messages. Two or more: focus the summary, which lists them.
   * One: it is said beside its field, which takes focus (as contact and signup do).
   */
  function refuse(index: number) {
    flushSync(() => {
      checked[index] = true;
      step = index;
    });
    const found = problems[index];
    if (found.length > 1) summary?.focus();
    else if (found[0]) document.getElementById(found[0][0])?.focus();
  }

  function goTo(index: number) {
    flushSync(() => (step = index));
    heading?.focus();
  }

  function next() {
    if (problemsOf(step).length) return refuse(step);
    reached = Math.max(reached, step + 1);
    goTo(step + 1);
  }

  /** Marks every step with a problem as tried and opens the first; false when there is none. */
  function refuseFirst(): boolean {
    const failing = steps.findIndex((_, i) => problemsOf(i).length > 0);
    if (failing < 0) return false;
    steps.forEach((_, i) => (checked[i] = checked[i] || problemsOf(i).length > 0));
    refuse(failing);
    return true;
  }

  const create: Parameters<typeof createRestaurant.enhance>[0] = async ({ submit }) => {
    // Every step is checked before anything is sent; the first failing one opens.
    if (refuseFirst()) return;

    const sent = { ...values, logo: logoFile };
    if (await submit()) {
      // Success redirects to the new restaurant; a lapsed session's redirect lands on login.
      if (page.route.id === '/admin/restaurants/[id]') {
        toast.success('Restaurant created. Invite the owner, then get the table card made.');
      }
      return;
    }

    // A field's refusal goes back beside its field on its step (a refused slug
    // to step one); anything else is said under the form.
    const issues = createRestaurant.fields.allIssues() ?? [];
    refused = {
      sent,
      issues: issues.flatMap(({ path: [key], message }) =>
        isFieldId(key) ? [[key, message] as [RestaurantFieldId, string]] : []
      )
    };
    refusalMessage = issues.find(({ path: [key] }) => !isFieldId(key))?.message ?? null;
    if (refuseFirst()) return;
    await tick();
    refusal?.focus();
  };
</script>

<Seo title="New restaurant" description="Provision a restaurant account." noindex />

<div class="mb-6 min-w-0">
  <h1 class="font-display text-4xl text-balance sm:text-5xl">New restaurant</h1>
  <p class="mt-2.5 max-w-prose text-small leading-relaxed text-pretty text-muted-foreground">
    Nothing is created until the last step.
    <a
      href="/admin/handbook#create"
      class="font-medium whitespace-nowrap text-foreground underline underline-offset-[3px]"
    >
      What each field is for
    </a>
  </p>
</div>

<!-- Three pills: the current one charcoal, a finished one marked with the lamp.
     A step not yet reached is not a control: the order is enforced, and Create
     checks all three anyway. Below `sm` only the current step keeps its label. -->
<nav use:rail aria-label="Steps" class="-mx-4 mb-6 rail-fade overflow-x-auto px-4 py-1">
  <ol class="flex min-w-max items-center gap-2">
    {#each steps as s, i (s.label)}
      {@const complete = done[i] && i < reached && i !== step}
      {@const pill = [
        'flex items-center gap-2 rounded-full py-2 text-sm font-bold whitespace-nowrap',
        i === step ? 'bg-foreground pr-4 pl-2 text-background' : 'bg-card pr-2 pl-2 sm:pr-4',
        i !== step && i <= reached && 'shadow-hard',
        i > reached && 'text-muted-foreground'
      ]}
      <li class="flex items-center gap-2">
        {#snippet inner()}
          <span
            class={[
              'flex size-6.5 shrink-0 items-center justify-center rounded-full font-display text-caption tabular-nums',
              i === step
                ? 'bg-card text-foreground'
                : complete
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-background'
            ]}
          >
            {#if complete}
              <CheckIcon class="size-3.5" aria-hidden="true" />
              <span class="sr-only">Done:</span>
            {:else}
              {i + 1}
            {/if}
          </span>
          <span class={[i !== step && 'max-sm:sr-only']}>{s.label}</span>
        {/snippet}
        {#if i <= reached}
          <button
            type="button"
            onclick={() => goTo(i)}
            aria-current={i === step ? 'step' : undefined}
            class={pill}
          >
            {@render inner()}
          </button>
        {:else}
          <span class={pill}>{@render inner()}</span>
        {/if}
        {#if i < steps.length - 1}
          <span class="h-0.5 w-6 shrink-0 bg-border max-[359px]:w-3" aria-hidden="true"></span>
        {/if}
      </li>
    {/each}
  </ol>
</nav>

<div class="grid gap-4 lg:grid-cols-[1.4fr_1fr] lg:items-start">
  <Card.Root class="gap-0 p-6">
    <p class="text-caption text-muted-foreground tabular-nums">
      Step {step + 1} of {steps.length}
    </p>
    <!-- Focused after each step change, so the new step is announced by its name. -->
    <h2 bind:this={heading} tabindex="-1" class="mt-1 text-2xl font-bold text-balance outline-none">
      {steps[step].title}
    </h2>
    <p class="mt-1.5 max-w-prose text-caption leading-relaxed text-pretty text-muted-foreground">
      {steps[step].blurb}
    </p>

    <!-- The error summary, from two problems up: each line a link to its field. -->
    <ErrorSummary errors={problems[step]} bind:ref={summary} class="mt-5" />

    <div class="mt-5">
      <form {...createRestaurant.enhance(create)} enctype="multipart/form-data" novalidate>
        {#each steps as s, i (s.label)}
          <fieldset hidden={i !== step}>
            <Field.FieldGroup>
              {#each s.sections as section (section)}
                <RestaurantFields
                  bind:values
                  fields={createRestaurant.fields}
                  {section}
                  {errors}
                  timezones={data.timezones}
                  placesEnabled={data.placesEnabled}
                  logoAccept={data.logoAccept}
                  onlogo={(file) => (logoFile = file)}
                />
              {/each}
            </Field.FieldGroup>
          </fieldset>
        {/each}

        {#if refusalMessage}
          <Alert.Root variant="destructive" bind:ref={refusal} tabindex={-1} class="mt-6">
            <CircleAlertIcon />
            <Alert.Description>{refusalMessage}</Alert.Description>
          </Alert.Root>
        {/if}

        <div
          class="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-background pt-6"
        >
          <!-- No Back on the first step: a control that can never be used is not shown. -->
          {#if step > 0}
            <Button
              type="button"
              variant="ghost"
              size="cta-sm"
              onclick={() => goTo(step - 1)}
              class="font-bold text-muted-foreground"
            >
              <ArrowLeftIcon data-icon="inline-start" />
              Back
            </Button>
          {/if}

          <!-- The lamp waits for the last step: Continue is charcoal, Create is lit. -->
          {#if step < steps.length - 1}
            <Button
              type="button"
              variant="cta-charcoal"
              size="cta-sm"
              class="ml-auto"
              onclick={next}
            >
              Continue
              <ArrowRightIcon data-icon="inline-end" />
            </Button>
          {:else}
            <Button type="submit" variant="cta" size="cta" class="ml-auto" pending={submitting}>
              {#if submitting}<Spinner data-icon="inline-start" />{/if}
              Create restaurant
            </Button>
          {/if}
        </div>
      </form>
    </div>
  </Card.Root>

  <aside class="flex flex-col gap-4 lg:sticky lg:top-24">
    <SignupPreview
      name={values.name}
      slug={values.slug}
      offerDescription={values.offerDescription}
      welcomePromoCode={values.welcomePromoCode}
      redemption={values.redemption}
      orderingUrl={values.orderingUrl}
      orderingAsked={reached >= 1}
      {logoFile}
    />

    <div class="rounded-3xl border-2 border-dashed border-border p-5">
      <p class="text-sm font-bold">On create</p>
      <ul class="mt-2.5 flex flex-col gap-2 text-caption leading-relaxed text-muted-foreground">
        <li class="flex gap-2">
          <CheckIcon class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>
            The signup page goes live at <span class="font-mono"
              >{signupPath(values.slug || '…')}</span
            >.
          </span>
        </li>
        <li class="flex gap-2">
          <CheckIcon class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>The welcome offer starts sending to anyone who signs up.</span>
        </li>
        <li class="flex gap-2">
          <CheckIcon class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>The birthday automation opens on the same wording, already on.</span>
        </li>
        <li class="flex gap-2">
          <CheckIcon class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>
            You land on the restaurant’s page to invite its owner and order the table card.
          </span>
        </li>
      </ul>
    </div>
  </aside>
</div>
