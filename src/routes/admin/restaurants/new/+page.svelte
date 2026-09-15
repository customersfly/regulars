<script lang="ts">
  import { tick } from 'svelte';
  import { enhance } from '$app/forms';
  import Seo from '$lib/components/seo.svelte';
  import RestaurantFields from '$lib/components/admin/restaurant-fields.svelte';
  import SignupPreview from '$lib/components/admin/signup-preview.svelte';
  import {
    RESTAURANT_SECTIONS,
    type RestaurantSectionId
  } from '$lib/components/admin/restaurant-form-sections';
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import * as Alert from '$lib/components/ui/alert';
  import * as Card from '$lib/components/ui/card';
  import * as Field from '$lib/components/ui/field';
  import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CheckIcon from '@lucide/svelte/icons/check';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import SparklesIcon from '@lucide/svelte/icons/sparkles';
  import StoreIcon from '@lucide/svelte/icons/store';
  import { cn } from '$lib/utils';
  import type { ActionData, PageData } from './$types';

  /**
   * Onboarding a restaurant as three steps. Still one `<form>`, and every step
   * stays mounted: a file input's selection does not survive leaving the
   * document, and one POST carries the logo with everything else. Navigation
   * is `type="button"` because a `required` field in a hidden step fails
   * validation with nothing focusable to complain about.
   */
  let { data, form }: { data: PageData; form: ActionData } = $props();

  interface Step {
    id: string;
    label: string;
    title: string;
    blurb: string;
    sections: RestaurantSectionId[];
  }

  // The four field groups, gathered into three steps. Derived only because the
  // first blurb reads `data`.
  let steps: readonly Step[] = $derived([
    {
      id: 'restaurant',
      label: 'Restaurant',
      title: 'Which restaurant is this?',
      blurb: data.placesEnabled
        ? 'Find it on Google and the name, address, review link and timezone fill themselves in. Check the signup URL before you move on. It is printed on the table cards and can never be changed.'
        : 'Check the signup URL before you move on. It is printed on the table cards and can never be changed.',
      sections: ['identity']
    },
    {
      id: 'offer',
      label: 'Welcome offer',
      title: 'What does a new VIP get?',
      blurb:
        'The offer a guest is given the moment they sign up, and the site their link takes them to. This wording also opens the birthday automation, which starts sending straight away.',
      sections: ['offer']
    },
    {
      id: 'finish',
      label: 'Brand & contact',
      title: 'Logo, replies and reviews',
      blurb:
        'All optional, and each one quietly switches something off when it is left empty. They can be filled in later from the restaurant’s settings. The owner invite happens there too.',
      sections: ['brand', 'contact']
    }
  ]);

  let step = $state(0);
  let submitting = $state(false);
  /** The field the last Continue or Create stopped on, in words. */
  let problem = $state<string | null>(null);
  let formEl = $state<HTMLFormElement | null>(null);
  let logoFile = $state<File | null>(null);

  // A failed submit re-renders without resetting, so nothing needs echoing back.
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

  // Whether a step has everything the server will insist on. Read from the
  // bound values, not the DOM, so the Google lookup's fills count too.
  let done = $derived([
    Boolean(values.name.trim() && values.slug.trim() && values.timezone.trim()),
    // The ordering site is required only while the link has an online door.
    Boolean(
      (values.redemption === 'in-store' || values.orderingUrl.trim()) &&
      values.offerDescription.trim()
    ),
    // The last step is entirely optional, so it is never outstanding.
    true
  ]);

  /** The step a given field lives in, for jumping to a validation failure. */
  function stepOf(field: Element): number {
    const panel = field.closest<HTMLElement>('[data-step]');
    return panel ? Number(panel.dataset.step) : 0;
  }

  /** Opens the step holding the first invalid field and reports it. True when it found one. */
  async function reportFirstInvalid(scope: ParentNode): Promise<boolean> {
    formEl?.querySelectorAll('[aria-invalid="true"][data-wizard-invalid]').forEach((el) => {
      el.removeAttribute('aria-invalid');
      el.removeAttribute('data-wizard-invalid');
    });
    const invalid = scope.querySelector<HTMLInputElement>(':invalid');
    if (!invalid) {
      problem = null;
      return false;
    }
    step = stepOf(invalid);
    // A hidden field cannot be focused or annotated until its step is shown.
    await tick();
    // Said on the page as well as in the browser's bubble, which disappears on the next keystroke.
    const label = invalid.id
      ? formEl?.querySelector(`label[for="${CSS.escape(invalid.id)}"]`)?.textContent?.trim()
      : null;
    invalid.setAttribute('aria-invalid', 'true');
    invalid.setAttribute('data-wizard-invalid', '');
    problem = `${label ? `${label}: ` : ''}${invalid.validationMessage}`;
    invalid.reportValidity();
    return true;
  }

  async function next() {
    const panel = formEl?.querySelector(`[data-step="${step}"]`);
    if (panel && (await reportFirstInvalid(panel))) return;
    step = Math.min(step + 1, steps.length - 1);
  }

  async function create() {
    if (!formEl) return;
    if (await reportFirstInvalid(formEl)) return;
    formEl.requestSubmit();
  }

  // Jumping from the rail deliberately does not validate; Continue and Create do.
  function goto(index: number) {
    step = index;
  }
</script>

<Seo title="New restaurant" description="Provision a restaurant account." noindex />

<div class="mb-6 flex flex-col gap-4">
  <Button href="/admin" variant="ghost" size="sm" class="-ml-2 self-start text-muted-foreground">
    <ArrowLeftIcon />
    All restaurants
  </Button>

  <div class="flex items-start gap-4">
    <span
      class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary-ink"
    >
      <StoreIcon class="size-5" />
    </span>
    <div class="min-w-0">
      <h1 class="font-display text-2xl font-semibold tracking-tight sm:text-3xl">
        Onboard a restaurant
      </h1>
      <p class="mt-1 max-w-prose text-sm text-muted-foreground">
        Three steps, one save. Nothing is created until the last one, and everything except the
        signup URL can be changed afterwards.
      </p>
    </div>
  </div>
</div>

<nav aria-label="Onboarding steps" class="mb-6 overflow-x-auto">
  <ol class="flex min-w-max items-center gap-2 sm:min-w-0">
    {#each steps as s, i (s.id)}
      {@const current = i === step}
      {@const complete = done[i] && i < step}
      <li class="flex flex-1 items-center gap-2">
        <button
          type="button"
          onclick={() => goto(i)}
          aria-current={current ? 'step' : undefined}
          class={cn(
            'flex flex-1 items-center gap-2.5 rounded-full border px-3 py-2 text-left transition-colors',
            current
              ? 'border-transparent bg-foreground text-background shadow-sm'
              : 'border-border bg-card/50 text-muted-foreground hover:bg-muted hover:text-foreground'
          )}
        >
          <span
            class={cn(
              'flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums',
              current
                ? 'bg-background/20'
                : complete
                  ? 'bg-primary/20 text-primary-ink'
                  : 'bg-muted text-muted-foreground'
            )}
          >
            {#if complete}
              <CheckIcon class="size-3.5" />
            {:else}
              {i + 1}
            {/if}
          </span>
          <span class="truncate text-sm font-medium">{s.label}</span>
        </button>
        {#if i < steps.length - 1}
          <span class="h-px w-3 shrink-0 bg-border sm:w-6" aria-hidden="true"></span>
        {/if}
      </li>
    {/each}
  </ol>
</nav>

<div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
  <Card.Root>
    <Card.Header>
      <Card.Title class="font-display text-xl">{steps[step].title}</Card.Title>
      <Card.Description class="max-w-prose">{steps[step].blurb}</Card.Description>
    </Card.Header>
    <Card.Content>
      <form
        method="post"
        enctype="multipart/form-data"
        bind:this={formEl}
        use:enhance={() => {
          submitting = true;
          return async ({ update }) => {
            submitting = false;
            await update({ reset: false });
          };
        }}
      >
        {#each steps as s, i (s.id)}
          <!-- Hidden, never unmounted: unmounting would drop the picked logo. -->
          <Field.FieldGroup data-step={i} class={i === step ? undefined : 'hidden'}>
            {#each s.sections as section (section)}
              <RestaurantFields
                bind:values
                {section}
                timezones={data.timezones}
                placesEnabled={data.placesEnabled}
                logoAccept={data.logoAccept}
                onlogo={(file) => (logoFile = file)}
                seedsBirthdayOffer
              />
            {/each}
          </Field.FieldGroup>
        {/each}

        {#if problem}
          <Alert.Root variant="destructive" class="mt-6" aria-live="polite">
            <CircleAlertIcon />
            <Alert.Description>{problem}</Alert.Description>
          </Alert.Root>
        {/if}

        {#if form?.message}
          <Alert.Root variant="destructive" class="mt-6">
            <CircleAlertIcon />
            <Alert.Description>{form.message}</Alert.Description>
          </Alert.Root>
        {/if}

        <!-- Both `type="button"`: the browser refuses silently over a `required` field in a hidden step. -->
        <div class="mt-8 flex flex-wrap items-center justify-between gap-3 border-t pt-6">
          <Button
            type="button"
            variant="ghost"
            onclick={() => goto(step - 1)}
            disabled={step === 0}
            class="text-muted-foreground"
          >
            <ArrowLeftIcon />
            Back
          </Button>

          {#if step < steps.length - 1}
            <Button type="button" onclick={next}>
              Continue
              <ArrowRightIcon data-icon="inline-end" />
            </Button>
          {:else}
            <Button type="button" size="lg" onclick={create} disabled={submitting}>
              {#if submitting}<Spinner />{/if}
              Create restaurant
            </Button>
          {/if}
        </div>
      </form>
    </Card.Content>
  </Card.Root>

  <aside class="flex flex-col gap-4 lg:sticky lg:top-6">
    <SignupPreview
      name={values.name}
      slug={values.slug}
      offerDescription={values.offerDescription}
      welcomePromoCode={values.welcomePromoCode}
      redemption={values.redemption}
      orderingUrl={values.orderingUrl}
      {logoFile}
    />

    <div class="rounded-2xl border border-dashed p-4">
      <p class="flex items-center gap-2 text-sm font-medium">
        <SparklesIcon class="size-4 shrink-0 text-primary-ink" />
        On create
      </p>
      <ul
        class="mt-2 flex list-disc flex-col gap-1 pl-4 text-xs leading-relaxed text-muted-foreground"
      >
        <li>
          The signup page goes live at <span class="font-mono">/{values.slug || '…'}/vip</span>.
        </li>
        <li>The welcome offer starts sending to anyone who signs up.</li>
        <li>The birthday automation opens on the same wording, already on.</li>
        <li>You land on the restaurant's page to invite its owner and order the table card.</li>
      </ul>
    </div>
  </aside>
</div>
