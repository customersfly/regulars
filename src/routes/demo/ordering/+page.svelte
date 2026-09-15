<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import DemoStepper from '$lib/components/demo/demo-stepper.svelte';
  import GuestPage from '$lib/components/guest/guest-page.svelte';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import MenuRule from '$lib/components/guest/menu-rule.svelte';
  import { Button } from '$lib/components/ui/button';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  /**
   * Two lines of an invented menu, so the card reads as an order in progress
   * rather than as a notice. They are labelled a sample on the card itself:
   * Trattoria Sole has no menu, and prices we made up must not pass for one.
   */
  const sampleMenu = [
    { item: 'Margherita', price: '$14' },
    { item: 'Caesar salad', price: '$11' }
  ];

  /**
   * What the tap just did, as three facts — told beside the stand-in page
   * rather than inside it, since a real ordering site says none of this.
   *
   * All three are things the click really causes: `/go/{token}` stamps
   * `clickedAt`, the reminder stage selects only offers whose link is still
   * untouched, and the review request is timed off the click rather than off
   * the offer.
   */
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

<!-- Where the demo's tracked offer links land (the demo restaurant's
     `orderingUrl` points here). A real restaurant's guests land on its real
     online-ordering site; the fictional Trattoria Sole has none, so the paper
     card stands in for one — letterhead, an order, the gift applied at
     checkout — and the narration sits outside it, under its own heading. -->

<Seo
  title="{data.restaurantName} · order online"
  description="The demo's stand-in ordering site."
/>

<GuestPage>
  {#snippet stepper()}
    <DemoStepper step={3} done={data.ownOffer ? 2 : 0} tone="paper" />
  {/snippet}

  <p class="mb-6 text-center text-sm text-pretty text-muted-foreground">
    This is where your own online-ordering site opens. {data.restaurantName} is fictional, so this page
    stands in for it.
  </p>

  <article class="paper-card overflow-hidden">
    <header class="px-6 pt-9 pb-6 text-center sm:px-10">
      <BrandMark
        name={data.restaurantName}
        logoKey={null}
        size="xl"
        class="mx-auto mb-5"
      />
      <p class="mb-3 text-[11px] font-semibold tracking-[0.3em] text-primary-ink uppercase">
        {data.restaurantName}
      </p>
      <h1 class="font-display text-2xl leading-tight text-balance sm:text-3xl">Order online</h1>
      <MenuRule class="mx-auto mt-5 max-w-32" />
    </header>

    <section class="border-t border-dashed px-6 py-6 sm:px-10" aria-labelledby="order-heading">
      <div class="flex items-baseline justify-between gap-3">
        <h2 id="order-heading" class="font-semibold">Your order</h2>
        <p class="text-xs text-muted-foreground">Sample menu</p>
      </div>

      <ul class="mt-3 divide-y text-sm">
        {#each sampleMenu as { item, price } (item)}
          <li class="flex items-baseline justify-between gap-4 py-2.5">
            <span>{item}</span>
            <span class="tabular-nums">{price}</span>
          </li>
        {/each}
        <!-- The gift, spent the way an ordering site spends a discount: as a
             line on the order, not a panel above it. -->
        <li class="flex items-baseline justify-between gap-4 py-2.5">
          <span class="min-w-0">
            <span class="block font-medium text-primary-ink">{data.offerDescription}</span>
            <span class="block text-xs text-muted-foreground">
              {data.ownOffer ? 'Your gift' : 'The gift they arrive with'}
            </span>
          </span>
          <span class="shrink-0 text-primary-ink">applied</span>
        </li>
      </ul>

      {#if data.promoCode}
        <!-- The code in the guest's own message, never a literal: see the load. -->
        <p class="mt-3 text-sm text-muted-foreground">
          Code
          <span
            class="mx-1 rounded-md bg-muted px-2 py-0.5 font-mono font-semibold tracking-wider text-foreground"
            >{data.promoCode}</span
          >
          applied
        </p>
      {/if}

      <Button size="guest" class="mt-6 w-full" disabled aria-describedby="order-sample-note">
        Place order
      </Button>
      <p id="order-sample-note" class="mt-2 text-center text-xs text-muted-foreground">
        Sample site. Nothing is ordered
      </p>
    </section>
  </article>

  <section class="mt-10" aria-labelledby="tap-heading">
    <h2 id="tap-heading" class="font-display text-lg font-semibold tracking-tight">
      What the tap just did
    </h2>
    <ul class="mt-3 flex flex-col gap-3 text-sm leading-relaxed text-pretty">
      {#each consequences as { title, copy } (title)}
        <li>
          <span class="font-semibold">{title}.</span>
          <span class="text-muted-foreground">{copy}</span>
        </li>
      {/each}
    </ul>
    <!-- The demo restaurant sends neither follow-up — a demo click is
         anyone's, and mailing review requests off those would mail strangers
         (functional spec §8). The previews are how they are shown instead. -->
    <p class="mt-4 text-xs leading-relaxed text-pretty text-muted-foreground">
      Neither follow-up is actually sent during the demo. Both follow-ups are previewed on the
      <a href="/demo/messages" class="underline underline-offset-2 hover:text-foreground">
        messages page</a
      >.
    </p>
  </section>

  <div class="mt-8 flex flex-col items-center gap-3">
    <Button href="/demo/dashboard" variant="cta" size="cta" class="w-full">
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
