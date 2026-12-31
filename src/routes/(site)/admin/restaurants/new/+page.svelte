<script lang="ts">
  import { flushSync, tick } from 'svelte';
  import { toast } from 'svelte-sonner';
  import { rail } from '#lib/attachments/rail.js';
  import { signupPath } from '#lib/guest-links.js';
  import {
    restaurantProblems,
    type RestaurantField,
    type RestaurantInput,
  } from '#lib/validation.js';
  import Seo from '#lib/components/seo.svelte';
  import { fieldIssues, fieldName, formIssue } from '#lib/components/admin/issues.js';
  import RestaurantFields, {
    type RestaurantFieldErrors,
    type RestaurantSectionId,
  } from '#lib/components/admin/restaurant-fields.svelte';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import { ErrorSummary } from '#lib/components/ui/error-summary/index.js';
  import * as Field from '#lib/components/ui/field/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CheckIcon from '@lucide/svelte/icons/check';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import { createRestaurant, getNewRestaurantForm } from './new.remote';

  /**
   * A restaurant in three steps of one remote form. Every step stays mounted and is only
   * `hidden`, since a file input's selection does not survive unmounting. Continue checks its
   * step and Create checks all three with the shared rules; the server checks everything again
   * and a slug it refuses goes back beside its field on step one.
   */
  const setup = $derived(await getNewRestaurantForm());

  const STEPS: readonly {
    label: string;
    title: string;
    blurb: string;
    sections: RestaurantSectionId[];
    fields: RestaurantField[];
  }[] = [
    {
      label: 'Restaurant',
      title: 'Which restaurant is this?',
      blurb: 'The name guests see, the signup URL, the time zone and the address.',
      sections: ['identity'],
      fields: ['name', 'slug', 'timezone', 'address'],
    },
    {
      label: 'Welcome offer',
      title: 'What does a new VIP get?',
      blurb: 'The gift a guest gets the moment they sign up, and where its link takes them.',
      sections: ['ordering'],
      fields: [
        'redemption',
        'orderingUrl',
        'orderingPhone',
        'offerDescription',
        'welcomePromoCode',
      ],
    },
    {
      label: 'Brand and reviews',
      title: 'Logo, replies and reviews',
      blurb: 'All optional. The owner can change the logo and reply-to address later.',
      sections: ['brand', 'reviews'],
      fields: ['logo', 'contactEmail', 'googleReviewUrl'],
    },
  ];

  let step = $state(0);
  // The furthest step reached: the pills up to it can be clicked, the rest wait.
  let reached = $state(0);
  // Which steps have been checked, so a message never appears before its step was tried.
  let checked = $state([false, false, false]);
  let logoFile = $state<File | null>(null);
  let heading = $state<HTMLElement | null>(null);
  let summary = $state<HTMLElement | null>(null);
  let refusal = $state<HTMLElement | null>(null);

  let values = $state<RestaurantInput>({
    name: '',
    slug: '',
    timezone: 'America/New_York',
    address: '',
    googlePlaceId: '',
    googleReviewUrl: '',
    redemption: 'online',
    orderingUrl: '',
    orderingPhone: '',
    offerDescription: '',
    welcomePromoCode: '',
    contactEmail: '',
  });

  // What the server last refused on a field, kept while that field still holds the same value.
  let refused = $state<{ field: RestaurantField; value: string | File | null; message: string }[]>(
    [],
  );
  let formMessage = $state<string | undefined>();

  const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

  function logoProblem(): string | null {
    if (!logoFile) return null;
    if (!LOGO_TYPES.includes(logoFile.type))
      return 'Choose a PNG, JPEG or WebP image for the logo.';
    return logoFile.size > 2 * 1024 * 1024 ? 'Choose a logo of 2 MB or less.' : null;
  }

  // The file itself, not its name: a corrected logo often keeps the name of the refused one.
  const valueOf = (field: RestaurantField) => (field === 'logo' ? logoFile : values[field]);

  /** Each step's problems, in the order its fields appear. */
  function problemsOf(index: number): [RestaurantField, string][] {
    const fields = STEPS[index].fields;
    const out = restaurantProblems(values).filter(([field]) => fields.includes(field));
    const logo = fields.includes('logo') ? logoProblem() : null;
    if (logo) out.unshift(['logo', logo]);
    for (const r of refused) {
      if (
        fields.includes(r.field) &&
        valueOf(r.field) === r.value &&
        !out.some(([f]) => f === r.field)
      ) {
        out.push([r.field, r.message]);
      }
    }
    return out.sort(([a], [b]) => fields.indexOf(a) - fields.indexOf(b));
  }

  let found = $derived(STEPS.map((_, i) => problemsOf(i)));
  // Live once a step has been tried: a fixed field's message goes as it is fixed.
  let problems = $derived(found.map((list, i) => (checked[i] ? list : [])));
  let errors: RestaurantFieldErrors = $derived(Object.fromEntries(problems.flat()));
  let done = $derived(found.map((list) => list.length === 0));
  let submitting = $derived(createRestaurant.pending > 0);

  /** Shows a step's messages: from two, the focused summary lists them; one takes its field. */
  function showProblems(index: number) {
    flushSync(() => {
      checked[index] = true;
      step = index;
    });
    const shown = problems[index];
    if (shown.length > 1) {
      // The step's heading leads, clear of the floating header; focus alone would scroll only
      // as far as the summary and leave the heading under it.
      heading?.scrollIntoView({ block: 'start' });
      summary?.focus({ preventScroll: true });
    } else if (shown[0]) document.getElementById(shown[0][0])?.focus();
  }

  function goTo(index: number) {
    flushSync(() => (step = index));
    heading?.focus();
  }

  function next() {
    if (found[step].length) return showProblems(step);
    reached = Math.max(reached, step + 1);
    goTo(step + 1);
  }
</script>

<Seo title="New restaurant" description="Provision a restaurant account." noindex />

<div class="mb-6 min-w-0">
  <h1 class="font-display text-4xl text-balance sm:text-5xl">New restaurant</h1>
  <p class="mt-2.5 max-w-prose text-small leading-relaxed text-pretty text-muted-foreground">
    Nothing is created until the last step.
    <a
      href="/admin/handbook"
      class="font-medium whitespace-nowrap text-foreground underline underline-offset-[3px]"
    >
      What each field is for
    </a>
  </p>
</div>

<!-- Three pills: the current one charcoal, a finished one marked with the lamp. A step not
     yet reached is not a control. Below `sm` only the current step keeps its label. -->
<nav {@attach rail} aria-label="Steps" class="-mx-4 mb-6 rail-fade overflow-x-auto px-4 py-1">
  <ol class="flex min-w-max items-center gap-2">
    {#each STEPS as s, i (s.label)}
      {const complete = $derived(done[i] && i < reached && i !== step)}
      {const pill = $derived([
        'flex items-center gap-2 rounded-full py-2 text-sm font-bold whitespace-nowrap',
        i === step ? 'bg-foreground pr-4 pl-2 text-background' : 'bg-card pr-2 pl-2 sm:pr-4',
        i !== step && i <= reached && 'shadow-hard',
        i > reached && 'text-muted-foreground',
      ])}
      <li class="flex items-center gap-2">
        {#snippet inner()}
          <span
            class={[
              'flex size-6.5 shrink-0 items-center justify-center rounded-full font-display text-caption tabular-nums',
              i === step
                ? 'bg-card text-foreground'
                : complete
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-background',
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
        {#if i < STEPS.length - 1}
          <span class="h-0.5 w-6 shrink-0 bg-border max-[359px]:w-3" aria-hidden="true"></span>
        {/if}
      </li>
    {/each}
  </ol>
</nav>

<div class="grid gap-4 lg:grid-cols-[1.4fr_1fr] lg:items-start">
  <Card.Root class="gap-0 p-6">
    <p class="text-caption text-muted-foreground tabular-nums">Step {step + 1} of {STEPS.length}</p>
    <!-- Focused after each step change, so the new step is announced by its name. -->
    <h2 bind:this={heading} tabindex="-1" class="mt-1 text-2xl font-bold text-balance outline-none">
      {STEPS[step].title}
    </h2>
    <p class="mt-1.5 max-w-prose text-caption leading-relaxed text-pretty text-muted-foreground">
      {STEPS[step].blurb}
    </p>

    <ErrorSummary errors={problems[step]} bind:ref={summary} class="mt-5" />

    <form
      class="mt-5"
      enctype="multipart/form-data"
      novalidate
      {...createRestaurant.enhance(async ({ submit }) => {
        // Every step is checked before anything is sent; the first failing one opens.
        const failing = found.findIndex((list) => list.length > 0);
        if (failing >= 0) {
          found.forEach((list, i) => (checked[i] = checked[i] || list.length > 0));
          return showProblems(failing);
        }
        formMessage = undefined;
        if (await submit()) {
          toast.success('Restaurant created. Invite the owner, then get the table card made.');
          return;
        }
        const issues = fieldIssues(createRestaurant);
        refused = Object.entries(issues).map(([field, message]) => ({
          field: field as RestaurantField,
          value: valueOf(field as RestaurantField),
          message,
        }));
        formMessage = formIssue(createRestaurant);
        const first = STEPS.findIndex((s) => s.fields.some((field) => field in issues));
        if (first >= 0) {
          checked[first] = true;
          showProblems(first);
        } else {
          await tick();
          refusal?.focus();
        }
      })}
    >
      {#each STEPS as s, i (s.label)}
        <fieldset hidden={i !== step}>
          <Field.FieldGroup>
            {#each s.sections as section (section)}
              <RestaurantFields
                bind:values
                bind:logoFile
                {section}
                {errors}
                timezones={setup.timezones}
                placesEnabled={setup.placesEnabled}
                logoAccept={setup.logoAccept}
                named={(field) =>
                  fieldName(createRestaurant, field, field === 'logo' ? 'file' : 'text')
                }
              />
            {/each}
          </Field.FieldGroup>
        </fieldset>
      {/each}

      {#if formMessage}
        <Alert.Root variant="destructive" bind:ref={refusal} tabindex={-1} class="mt-6">
          <CircleAlertIcon />
          <Alert.Description>{formMessage}</Alert.Description>
        </Alert.Root>
      {/if}

      <div
        class="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-background pt-6"
      >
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
        {#if step < STEPS.length - 1}
          <Button type="button" variant="cta-charcoal" size="cta-sm" class="ml-auto" onclick={next}>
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
  </Card.Root>

  <aside class="rounded-3xl border-2 border-dashed border-border p-5 lg:sticky lg:top-24">
    <p class="text-sm font-bold">On create</p>
    <ul class="mt-2.5 flex flex-col gap-2 text-caption leading-relaxed text-muted-foreground">
      <li class="flex gap-2">
        <CheckIcon class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        <span>
          The signup page goes live at
          <span class="font-mono">
            {signupPath(values.slug || '…')}
          </span>.
        </span>
      </li>
      <li class="flex gap-2">
        <CheckIcon class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        <span>The welcome offer starts sending to anyone who signs up.</span>
      </li>
      <li class="flex gap-2">
        <CheckIcon class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        <span>The birthday offer opens on the same wording, already on.</span>
      </li>
      <li class="flex gap-2">
        <CheckIcon class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        <span>Refer a friend is set up and left off until the owner turns it on.</span>
      </li>
      <li class="flex gap-2">
        <CheckIcon class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        <span>You land on the restaurant’s page to invite its owner and order the table card.</span>
      </li>
    </ul>
  </aside>
</div>
