<script lang="ts">
  import { flushSync, tick } from 'svelte';
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import { rail } from '$lib/actions/rail';
  import Seo from '$lib/components/seo.svelte';
  import RestaurantFields, {
    type RestaurantFieldErrors,
    type RestaurantFieldId,
    type RestaurantSectionId
  } from '$lib/components/admin/restaurant-fields.svelte';
  import SignupPreview from '$lib/components/admin/signup-preview.svelte';
  import * as Alert from '$lib/components/ui/alert';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Field from '$lib/components/ui/field';
  import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CheckIcon from '@lucide/svelte/icons/check';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import { signupPath } from '$lib/guest-links';
  import { modeOf, redeemsOnline } from '$lib/redemption';
  import { SLUG_MAX_LENGTH } from '$lib/slugify';
  import { EMAIL_RE, PROMO_CODE_RE, SLUG_MIN_LENGTH, SLUG_RE } from '$lib/input-shapes';
  import type { ActionData, PageData } from './$types';

  /**
   * Onboarding a restaurant in three steps of one form. Every step stays
   * mounted and is only `hidden`: a file input's selection does not survive
   * unmounting, and one POST carries the logo with everything else. The form is
   * `novalidate`: Continue checks its step and Create checks all three against
   * the rules below, and a failure puts our own message under each field and a
   * summary, focused, at the top of the step. The server checks everything again.
   */
  let { data, form }: { data: PageData; form: ActionData } = $props();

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
        ? 'Find it on Google to fill in the rest, then check the signup URL: it is printed and permanent.'
        : 'Check the signup URL before you continue: it is printed on the table cards and permanent.',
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
      blurb: 'All optional, and all editable later from the owner’s Settings.',
      sections: ['brand', 'contact']
    }
  ]);

  let step = $state(0);
  // The furthest step reached: the pills up to it can be clicked, the rest wait.
  let reached = $state(0);
  // Which steps have been checked, so a message never appears before its step was tried.
  let checked = $state([false, false, false]);
  let submitting = $state(false);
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

  // The slug the server last refused, and why: shown by the field until it changes.
  let rejected = $derived(
    form && 'rejectedSlug' in form && form.rejectedSlug
      ? { slug: form.rejectedSlug, message: form.message }
      : null
  );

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
      } else if (rejected && slug === rejected.slug) out.push(['slug', rejected.message]);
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
    return out;
  }

  // Live once a step has been tried: a fixed field's message goes as it is fixed.
  let problems = $derived(steps.map((_, i) => (checked[i] ? problemsOf(i) : [])));
  let errors: RestaurantFieldErrors = $derived(Object.fromEntries(problems.flat()));
  // Whether a step has what the server insists on, for the pills' check marks.
  let done = $derived(steps.map((_, i) => problemsOf(i).length === 0));

  /** Shows a step's messages and puts focus on its summary. */
  function refuse(index: number) {
    flushSync(() => {
      checked[index] = true;
      step = index;
    });
    summary?.focus();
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

  /** Moves to a summary line's field, on its own step. */
  function focusField(event: MouseEvent, id: RestaurantFieldId) {
    event.preventDefault();
    document.getElementById(id)?.focus();
  }
</script>

<Seo title="New restaurant" description="Provision a restaurant account." noindex />

<div class="mb-6 min-w-0">
  <h1 class="font-display text-4xl text-balance sm:text-5xl">New restaurant</h1>
  <p class="mt-2.5 max-w-prose text-small leading-relaxed text-pretty text-muted-foreground">
    Nothing is created until the last step, and the signup URL can’t change afterwards.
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
          <span class="h-0.5 w-6 shrink-0 bg-border" aria-hidden="true"></span>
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

    <!-- The error summary: every problem on this step, each a link to its field. -->
    {#if problems[step].length}
      <Alert.Root variant="destructive" bind:ref={summary} tabindex={-1} class="mt-5">
        <CircleAlertIcon />
        <Alert.Title>
          {problems[step].length === 1
            ? 'One thing to fix'
            : `${problems[step].length} things to fix`}
        </Alert.Title>
        <Alert.Description>
          <ul class="mt-1 flex flex-col gap-1">
            {#each problems[step] as [id, message] (id)}
              <li>
                <a
                  href="#{id}"
                  onclick={(event) => focusField(event, id)}
                  class="underline underline-offset-[3px]"
                >
                  {message}
                </a>
              </li>
            {/each}
          </ul>
        </Alert.Description>
      </Alert.Root>
    {/if}

    <div class="mt-5">
      <form
        method="post"
        enctype="multipart/form-data"
        novalidate
        use:enhance={({ cancel }) => {
          // Every step is checked before anything is sent; the first failing one opens.
          const failing = steps.findIndex((_, i) => problemsOf(i).length > 0);
          if (failing >= 0) {
            cancel();
            steps.forEach((_, i) => (checked[i] = checked[i] || problemsOf(i).length > 0));
            refuse(failing);
            return;
          }
          submitting = true;
          return async ({ result, update }) => {
            submitting = false;
            await update({ reset: false });
            if (result.type === 'redirect') {
              toast.success('Restaurant created. Invite the owner, then get the table card made.');
            } else if (rejected) {
              // A slug the server refused goes back beside its field on step one.
              refuse(0);
            } else {
              await tick();
              refusal?.focus();
            }
          };
        }}
      >
        {#each steps as s, i (s.label)}
          <fieldset hidden={i !== step}>
            <Field.FieldGroup>
              {#each s.sections as section (section)}
                <RestaurantFields
                  bind:values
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

        {#if form?.message && !rejected}
          <Alert.Root variant="destructive" bind:ref={refusal} tabindex={-1} class="mt-6">
            <CircleAlertIcon />
            <Alert.Description>{form.message}</Alert.Description>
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
            <Button type="submit" variant="cta" size="cta" class="ml-auto" disabled={submitting}>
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
