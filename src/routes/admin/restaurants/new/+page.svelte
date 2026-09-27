<script lang="ts">
  import { flushSync } from 'svelte';
  import { enhance } from '$app/forms';
  import { toast } from 'svelte-sonner';
  import { rail } from '$lib/actions/rail';
  import Seo from '$lib/components/seo.svelte';
  import RestaurantFields, {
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
  import { modeOf, redeemsOnline } from '$lib/redemption';
  import type { ActionData, PageData } from './$types';

  /**
   * Onboarding a restaurant in three steps of one form. Every step stays
   * mounted and is only `hidden`: a file input's selection does not survive
   * unmounting, and one POST carries the logo with everything else.
   */
  let { data, form }: { data: PageData; form: ActionData } = $props();

  const STEPS: readonly {
    label: string;
    title: string;
    blurb: string;
    sections: RestaurantSectionId[];
  }[] = [
    {
      label: 'Restaurant',
      title: 'Which restaurant is this?',
      blurb:
        'Check the signup URL before you move on. It is printed on the table cards and can never be changed.',
      sections: ['identity']
    },
    {
      label: 'Welcome offer',
      title: 'What does a new VIP get?',
      blurb:
        'The gift a guest is given at signup and where their link takes them. The same wording opens the birthday offer.',
      sections: ['offer']
    },
    {
      label: 'Brand & contact',
      title: 'Logo, replies and reviews',
      blurb: 'All optional, and each can be filled in later.',
      sections: ['brand', 'contact']
    }
  ];

  let step = $state(0);
  let submitting = $state(false);
  let logoFile = $state<File | null>(null);
  let fieldsets: HTMLFieldSetElement[] = $state([]);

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

  // Whether a step has what the server insists on, from the bound values so
  // the Google lookup's fills count too. The last step is all optional.
  let done = $derived([
    Boolean(values.name.trim() && values.slug.trim() && values.timezone.trim()),
    Boolean(
      (!redeemsOnline(modeOf(values.redemption)) || values.orderingUrl.trim()) &&
      values.offerDescription.trim()
    ),
    true
  ]);

  /**
   * The browser fires `invalid` on every failing field, in order, before it
   * reports the first. Opening that field's step synchronously lets the
   * browser focus it and show its message, on Continue and on Create alike.
   */
  let opened = false;
  function openInvalidStep(event: Event) {
    if (opened) return;
    opened = true;
    // One validation pass is one task; the next pass starts fresh.
    queueMicrotask(() => (opened = false));
    const index = fieldsets.findIndex((f) => f.contains(event.target as Node));
    if (index >= 0) flushSync(() => (step = index));
  }

  // A fieldset is barred from validation itself, so its fields are asked in order.
  function next() {
    const fields = [...fieldsets[step].elements] as HTMLInputElement[];
    if (fields.every((field) => field.reportValidity())) step += 1;
  }
</script>

<Seo title="New restaurant" description="Provision a restaurant account." noindex />

<h1 class="mb-6 font-display text-4xl">New restaurant</h1>

<!-- Jumping between steps does not validate; Continue and Create do. -->
<nav use:rail aria-label="Steps" class="-mx-4 mb-6 overflow-x-auto rail-fade px-4 py-1">
  <ol class="flex min-w-max items-center gap-2">
    {#each STEPS as s, i (s.label)}
      <li class="flex items-center gap-2">
        <button
          type="button"
          onclick={() => (step = i)}
          aria-current={i === step ? 'step' : undefined}
          class={[
            'flex items-center gap-2 rounded-full py-2 pr-4 pl-2 text-sm font-bold whitespace-nowrap',
            i === step ? 'bg-foreground text-background' : 'bg-card shadow-hard'
          ]}
        >
          <span
            class={[
              'flex size-6.5 shrink-0 items-center justify-center rounded-full font-display text-[13px] tabular-nums',
              i === step ? 'bg-card text-foreground' : 'bg-background'
            ]}
          >
            {#if done[i] && i < step}
              <CheckIcon class="size-3.5" aria-hidden="true" />
              <span class="sr-only">Done</span>
            {:else}
              {i + 1}
            {/if}
          </span>
          {s.label}
        </button>
        {#if i < STEPS.length - 1}
          <span class="h-0.5 w-6 shrink-0 bg-border" aria-hidden="true"></span>
        {/if}
      </li>
    {/each}
  </ol>
</nav>

<div class="grid gap-4 lg:grid-cols-[1.4fr_1fr] lg:items-start">
  <Card.Root>
    <Card.Header>
      <h2 class="text-2xl font-bold">{STEPS[step].title}</h2>
      <Card.Description>{STEPS[step].blurb}</Card.Description>
    </Card.Header>
    <Card.Content>
      <form
        method="post"
        enctype="multipart/form-data"
        oninvalidcapture={openInvalidStep}
        use:enhance={() => {
          submitting = true;
          return async ({ result, update }) => {
            submitting = false;
            await update({ reset: false });
            if (result.type === 'redirect') {
              toast.success('Restaurant created. Invite the owner, then get the table card made.');
            }
          };
        }}
      >
        {#each STEPS as s, i (s.label)}
          <fieldset bind:this={fieldsets[i]} hidden={i !== step}>
            <Field.FieldGroup>
              {#each s.sections as section (section)}
                <RestaurantFields
                  bind:values
                  {section}
                  timezones={data.timezones}
                  placesEnabled={data.placesEnabled}
                  logoAccept={data.logoAccept}
                  onlogo={(file) => (logoFile = file)}
                />
              {/each}
            </Field.FieldGroup>
          </fieldset>
        {/each}

        {#if form?.message}
          <Alert.Root variant="destructive" class="mt-6">
            <CircleAlertIcon />
            <Alert.Description>{form.message}</Alert.Description>
          </Alert.Root>
        {/if}

        <div class="mt-8 flex flex-wrap items-center justify-between gap-3">
          <Button
            type="button"
            variant="ghost"
            size="cta-sm"
            onclick={() => (step -= 1)}
            disabled={step === 0}
          >
            <ArrowLeftIcon data-icon="inline-start" />
            Back
          </Button>

          {#if step < STEPS.length - 1}
            <Button type="button" variant="cta-charcoal" size="cta-sm" onclick={next}>
              Continue
              <ArrowRightIcon data-icon="inline-end" />
            </Button>
          {:else}
            <Button type="submit" variant="cta" size="cta" disabled={submitting}>
              {#if submitting}<Spinner data-icon="inline-start" />{/if}
              Create restaurant
            </Button>
          {/if}
        </div>
      </form>
    </Card.Content>
  </Card.Root>

  <aside class="lg:sticky lg:top-6">
    <SignupPreview
      name={values.name}
      slug={values.slug}
      offerDescription={values.offerDescription}
      welcomePromoCode={values.welcomePromoCode}
      redemption={values.redemption}
      orderingUrl={values.orderingUrl}
      {logoFile}
    />
  </aside>
</div>
