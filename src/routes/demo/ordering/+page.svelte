<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import DemoStepper from '$lib/components/demo/demo-stepper.svelte';
  import GuestPage from '$lib/components/guest/guest-page.svelte';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import { Button } from '$lib/components/ui/button';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CheckIcon from '@lucide/svelte/icons/check';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  // Labelled a sample on the card itself: invented prices must not pass for a menu.
  const sampleMenu = [
    { item: 'Margherita', price: '$14' },
    { item: 'Caesar salad', price: '$11' }
  ];

  // All three are things the click really causes; keep them true of the code.
  const consequences = [
    {
      title: 'The click was counted',
      copy: 'It lands on the owner dashboard as a link click. First tap only. A second one changes nothing.'
    },
    {
      title: 'The reminder is off',
      copy: 'The four-day nudge only goes to guests whose link is still unused. This one no longer is.'
    },
    {
      title: 'The review ask is scheduled',
      copy: 'For a real restaurant, a Google review request follows one to three days later, late enough that the meal has happened.'
    }
  ];
</script>

<!-- Where the demo's tracked offer links land: the demo restaurant's
     `orderingUrl` points here, since the fictional restaurant has no real site. -->

<Seo
  title="{data.restaurantName} · order online"
  description="The demo's stand-in ordering site."
/>

<GuestPage>
  {#snippet stepper()}
    <DemoStepper step={3} done={data.ownOffer ? 2 : 0} tone="paper" />
  {/snippet}

  <!-- The strip the stand-in wears instead of a real restaurant's own header. -->
  <p
    class="-mx-4 -mt-10 mb-6 bg-muted px-4 py-3.5 text-xs leading-relaxed text-pretty text-muted-foreground"
  >
    This is where your own online-ordering site opens. {data.restaurantName} is fictional, so this page
    stands in for it.
  </p>

  <div class="flex items-center gap-2.5">
    <BrandMark name={data.restaurantName} logoKey={null} size="xs" tone="filled" />
    <p class="font-display text-base text-primary-ink">{data.restaurantName}</p>
  </div>

  <h1 class="mt-3.5 font-display text-[2.375rem] leading-[0.9] text-balance">Order online</h1>

  <article class="paper-card mt-3.5 p-5" aria-labelledby="order-heading">
    <div class="flex items-baseline justify-between gap-3 text-[13px] text-muted-foreground">
      <h2 id="order-heading">Your order</h2>
      <p>Sample menu</p>
    </div>

    <ul class="mt-3">
      {#each sampleMenu as { item, price } (item)}
        <li class="flex items-baseline justify-between gap-4 py-1.5">
          <span>{item}</span>
          <span class="tabular-nums">{price}</span>
        </li>
      {/each}
      <li
        class="mt-2.5 flex items-baseline justify-between gap-4 border-t border-border pt-2.5 font-bold text-primary-ink"
      >
        <span class="min-w-0">
          {data.offerDescription}
          <span class="block text-xs font-normal text-muted-foreground">
            {data.ownOffer ? 'Your gift' : 'The gift they arrive with'}
          </span>
        </span>
        <span class="shrink-0">applied</span>
      </li>
    </ul>

    {#if data.promoCode}
      <!-- The code in the guest's own message, never a literal: see the load. -->
      <p
        class="mt-3.5 inline-flex rounded-lg border-2 border-dashed border-primary-ink px-2.5 py-1 font-mono text-xs tracking-[0.1em] text-primary-ink"
      >
        {data.promoCode}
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
    <p id="order-sample-note" class="mt-2 text-center text-xs text-muted-foreground">
      Sample site. Nothing is ordered
    </p>
  </article>

  <section class="mt-8" aria-labelledby="tap-heading">
    <h2 id="tap-heading" class="font-bold">What the tap just did</h2>
    <ul class="mt-3 flex flex-col gap-2.5 text-sm leading-relaxed text-pretty">
      {#each consequences as { title, copy } (title)}
        <li class="flex gap-2">
          <CheckIcon class="mt-1 size-4 shrink-0 text-primary-ink" aria-hidden="true" />
          <span>
            <span class="font-bold">{title}.</span>
            <span class="text-muted-foreground">{copy}</span>
          </span>
        </li>
      {/each}
    </ul>
    <!-- The demo sends neither follow-up: a demo click is anyone's, and
         mailing off one would mail strangers. -->
    <p class="mt-4 text-xs leading-relaxed text-pretty text-muted-foreground">
      Neither follow-up is actually sent during the demo. Both follow-ups are previewed on the
      <a href="/demo/messages" class="underline underline-offset-2 hover:text-foreground">
        messages page</a
      >.
    </p>
  </section>

  <div class="mt-8 flex flex-col items-center gap-3">
    <!-- Charcoal, not the lamp: on the guest paper the restaurant's ink is the
         only accent, and it is too dark to letter a charcoal button with. -->
    <Button
      href="/demo/dashboard"
      variant="cta-inverse"
      size="guest"
      class="w-full text-background dark:text-background"
    >
      See it land on the dashboard
      <ArrowRightIcon />
    </Button>
    <a
      href="/demo"
      class="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
    >
      Back to the walkthrough
    </a>
  </div>
</GuestPage>
