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
  import { signupPath } from '$lib/guest-links';
  import { modeOf, redeemsOnline } from '$lib/redemption';
  import type { ActionData, PageData } from './$types';

  /**
   * Onboarding a restaurant in three steps of one form. Every step stays
   * mounted and is only `hidden`: a file input's selection does not survive
   * unmounting, and one POST carries the logo with everything else.
   */
  let { data, form }: { data: PageData; form: ActionData } = $props();

  // The four field groups, gathered into three steps. Derived only because the
  // first blurb reads `data`.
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
        ? 'Find it on Google and the name, address, review link and timezone fill themselves in. Check the signup URL before you move on. It is printed on the table cards and can never be changed.'
        : 'Check the signup URL before you move on. It is printed on the table cards and can never be changed.',
      sections: ['identity']
    },
    {
      label: 'Welcome offer',
      title: 'What does a new VIP get?',
      blurb:
        'The offer a guest is given the moment they sign up, and the site their link takes them to. This wording also opens the birthday automation, which starts sending straight away.',
      sections: ['offer']
    },
    {
      label: 'Brand & contact',
      title: 'Logo, replies and reviews',
      blurb:
        'All optional, and each one quietly switches something off when it is left empty. They can be filled in later from the restaurant’s settings. The owner invite happens there too.',
      sections: ['brand', 'contact']
    }
  ]);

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
   * The browser fires `invalid` on each failing field, in document order,
   * before it reports the first. Stepping back to that field's step,
   * synchronously, lets the browser focus it and show its message. Only ever
   * back: Continue checks the current step, and Create sits on the last.
   */
  function openInvalidStep(event: Event) {
    const index = fieldsets.findIndex((fieldset) => fieldset.contains(event.target as Node));
    if (index >= 0 && index < step) flushSync(() => (step = index));
  }

  // A fieldset is barred from validation itself, so its fields are asked in order.
  function next() {
    const fields = [...fieldsets[step].elements] as HTMLInputElement[];
    if (fields.every((field) => field.reportValidity())) step += 1;
  }
</script>

<Seo title="New restaurant" description="Provision a restaurant account." noindex />

<div class="mb-6 min-w-0">
  <h1 class="font-display text-4xl sm:text-5xl">Onboard a restaurant</h1>
  <p class="mt-2.5 max-w-prose text-small leading-relaxed text-muted-foreground">
    Three steps, one save. Nothing is created until the last one, and everything except the signup
    URL can be changed afterwards.
  </p>
</div>

<!-- Three pills: the current one charcoal, a finished one marked with the lamp.
     Jumping between steps does not validate; Continue and Create do. -->
<nav use:rail aria-label="Steps" class="-mx-4 mb-6 rail-fade overflow-x-auto px-4 py-1">
  <ol class="flex min-w-max items-center gap-2">
    {#each steps as s, i (s.label)}
      {@const complete = done[i] && i < step}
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
              <span class="sr-only">Done</span>
            {:else}
              {i + 1}
            {/if}
          </span>
          {s.label}
        </button>
        {#if i < steps.length - 1}
          <span class="h-0.5 w-6 shrink-0 bg-border" aria-hidden="true"></span>
        {/if}
      </li>
    {/each}
  </ol>
</nav>

<div class="grid gap-4 lg:grid-cols-[1.4fr_1fr] lg:items-start">
  <Card.Root class="gap-0 p-6">
    <h2 class="text-2xl font-bold">{steps[step].title}</h2>
    <p class="mt-1.5 max-w-prose text-caption leading-relaxed text-muted-foreground">
      {steps[step].blurb}
    </p>
    <div class="mt-5">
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
        {#each steps as s, i (s.label)}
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

        <div
          class="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-background pt-6"
        >
          <Button
            type="button"
            variant="ghost"
            size="cta-sm"
            onclick={() => (step -= 1)}
            disabled={step === 0}
            class="font-bold text-muted-foreground"
          >
            <ArrowLeftIcon data-icon="inline-start" />
            Back
          </Button>

          <!-- The lamp waits for the last step: Continue is charcoal, Create is lit. -->
          {#if step < steps.length - 1}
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
    </div>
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
            You land on the restaurant's page to invite its owner and order the table card.
          </span>
        </li>
      </ul>
    </div>
  </aside>
</div>
