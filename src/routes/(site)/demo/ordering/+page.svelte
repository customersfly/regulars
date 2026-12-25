<script lang="ts">
  import { numberWord } from '#lib/offer-text.js';
  import { STAGE_TIMING } from '#lib/stages.js';
  import { DAY_MS } from '#lib/wall-clock.js';
  import Seo from '#lib/components/seo.svelte';
  import GuestPage from '#lib/components/guest/guest-page.svelte';
  import Masthead from '#lib/components/guest/masthead.svelte';
  import DemoStepper from '#lib/components/demo/demo-stepper.svelte';
  import { STEPS_DONE } from '#lib/components/demo/steps.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CheckIcon from '@lucide/svelte/icons/check';

  let { data } = $props();

  // Labelled a sample on the card itself: made-up prices must not pass for a menu.
  const SAMPLE_MENU = [
    { item: 'Margherita', price: '$14' },
    { item: 'Caesar salad', price: '$11' },
  ];

  // What the tap really caused; keep these true of the code.
  const CONSEQUENCES = [
    {
      title: 'The tap was counted',
      copy: 'It lands on the owner’s dashboard as an offer link tapped. First tap only: a second changes nothing.',
    },
    {
      title: 'The nudge is off',
      copy: `The ${numberWord(STAGE_TIMING.reminder.opens / DAY_MS)}-day reminder only goes to guests whose gift is still unused.`,
    },
    {
      title: 'The review request is lined up',
      copy: 'At a real restaurant a Google review request follows a day or two later, once the meal has happened. The demo sends none.',
    },
  ];
</script>

<Seo
  title="{data.restaurantName} · order online"
  description="The demo’s stand-in ordering site."
  noindex
/>

<!-- Bare in the site layout: the restaurant's online door opens here, as its own site would. -->
<GuestPage accent={data.accent}>
  {#snippet stepper()}
    <DemoStepper
      current="gift"
      done={STEPS_DONE[data.progress]}
      token={data.token}
      next
      tone="paper"
    />
  {/snippet}

  <p
    class="-mx-4 -mt-10 mb-8 bg-muted px-4 py-3.5 text-caption leading-relaxed text-pretty text-muted-foreground"
  >
    This is where a restaurant’s own ordering site opens. {data.restaurantName} is made up, so this
    page stands in for it.
  </p>

  <Masthead name={data.restaurantName} logoKey={null} />

  <h1 class="mt-4 text-center font-display text-[2.25rem] leading-[0.95] text-balance">
    Order online
  </h1>

  <article class="paper-card mt-5 p-5" aria-labelledby="order-heading">
    <div class="flex items-baseline justify-between gap-3 text-caption text-muted-foreground">
      <h2 id="order-heading" class="font-bold text-foreground">Your order</h2>
      <p>Sample menu</p>
    </div>

    <ul class="mt-3">
      {#each SAMPLE_MENU as { item, price } (item)}
        <li class="flex items-baseline justify-between gap-4 py-1.5">
          <span>{item}</span>
          <span class="tabular-nums">{price}</span>
        </li>
      {/each}
      {#if data.gift.description}
        <li
          class="mt-2.5 flex items-baseline justify-between gap-4 border-t border-border pt-2.5 font-bold text-primary-ink"
        >
          <span class="min-w-0">
            {data.gift.description}
            <span class="block text-caption font-normal text-muted-foreground">
              {data.gift.own ? 'Your gift' : 'The gift a guest arrives with'}
            </span>
          </span>
          <span class="shrink-0">applied</span>
        </li>
      {/if}
    </ul>

    {#if data.gift.promoCode}
      <!-- The code in the guest's own message, read from their offer. -->
      <p
        class="mt-3.5 inline-flex rounded-lg border-2 border-dashed border-primary-ink px-2.5 py-1 font-mono text-caption tracking-[0.1em] text-primary-ink"
      >
        {data.gift.promoCode}
      </p>
    {/if}

    <Button
      size="guest"
      variant="secondary"
      class="mt-4 w-full"
      disabled
      aria-describedby="order-sample-note"
    >
      Place order
    </Button>
    <p id="order-sample-note" class="mt-2 text-center text-caption text-muted-foreground">
      A stand-in site. Nothing is ordered.
    </p>
  </article>

  {#if data.gift.own && data.tapped}
    <section class="mt-8" aria-labelledby="tap-heading">
      <h2 id="tap-heading" class="font-bold">What your tap just did</h2>
      <ul class="mt-3 flex flex-col gap-2.5 text-small leading-relaxed text-pretty">
        {#each CONSEQUENCES as { title, copy } (title)}
          <li class="flex gap-2">
            <CheckIcon class="mt-1 size-4 shrink-0 text-primary-ink" aria-hidden="true" />
            <span>
              <span class="font-bold">{title}.</span>
              <span class="text-muted-foreground">{copy}</span>
            </span>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  <div class="mt-8 flex flex-col items-center gap-2">
    <!-- The restaurant's ink, the guest paper's one filled button. -->
    <Button href="/demo/dashboard" size="guest" class="w-full">
      See it on the owner’s dashboard
      <ArrowRightIcon data-icon="inline-end" />
    </Button>
    <a
      href="/demo"
      class="inline-flex min-h-11 items-center text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
    >
      Back to the demo’s start
    </a>
  </div>
</GuestPage>
