<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import DemoStepper from '$lib/components/demo/demo-stepper.svelte';
  import GuestPage from '$lib/components/guest/guest-page.svelte';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import MenuRule from '$lib/components/guest/menu-rule.svelte';
  import { Button } from '$lib/components/ui/button';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import CheckIcon from '@lucide/svelte/icons/check';
  import TrendingUpIcon from '@lucide/svelte/icons/trending-up';
  import BellOffIcon from '@lucide/svelte/icons/bell-off';
  import StarIcon from '@lucide/svelte/icons/star';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  /**
   * What the tap just did, as three facts rather than one sentence.
   *
   * All three are things the click really causes: `/go/{token}` stamps
   * `clickedAt`, the reminder stage selects only offers whose link is still
   * untouched, and the review request is timed off the click rather than off
   * the offer. The old page said as much in a single line of body copy, where
   * the one moment in the walkthrough with three consequences read as an aside.
   */
  const consequences = [
    {
      icon: TrendingUpIcon,
      title: 'The click was counted',
      copy: 'It lands on the owner dashboard as a link click. First tap only — a second one changes nothing.'
    },
    {
      icon: BellOffIcon,
      title: 'The reminder is off',
      copy: 'The four-day nudge only goes to guests whose link is still unused. This one no longer is.'
    },
    {
      icon: StarIcon,
      title: 'The review ask is scheduled',
      copy: 'For a real restaurant, a Google review request follows one to three days later — late enough that the meal has happened.'
    }
  ];
</script>

<!-- Where the demo's tracked offer links land (the demo restaurant's
     `orderingUrl` points here). A real restaurant's guests land on its real
     online-ordering site; the fictional Trattoria Sole has none, so this page
     stands in for it and narrates what just happened: the click was recorded,
     and the guest is now where they place the order. -->

<Seo
  title="{data.restaurantName} — order online"
  description="The demo's stand-in ordering site."
/>

<GuestPage>
  {#snippet stepper()}
    <DemoStepper step={3} done={data.ownOffer ? 2 : 0} tone="paper" />
  {/snippet}

  <p class="mb-6 text-center text-sm text-muted-foreground">
    This is where your own online-ordering site opens. {data.restaurantName} is fictional, so this page
    stands in for it. The other door on the page you just left — Redeem in store — shows staff a countdown
    instead.
  </p>

  <article class="paper-card overflow-hidden">
    <header class="px-6 pt-9 pb-7 text-center sm:px-10">
      <BrandMark name={data.restaurantName} logoKey={null} class="mx-auto mb-5 size-16" />
      <p class="mb-3 text-[11px] font-semibold tracking-[0.3em] text-primary-ink uppercase">
        {data.restaurantName}
      </p>
      <h1 class="font-display text-2xl leading-tight text-balance sm:text-3xl">Order online</h1>
      <MenuRule class="mx-auto my-5 max-w-32" />

      <!-- The offer, drawn as the stub it is: the guest arrived holding
           something, and the ordering page is where they spend it. -->
      <div
        class="relative mx-auto max-w-xs rounded-2xl border border-dashed border-primary-ink/40 bg-primary/8 px-5 py-4"
      >
        <p class="text-[11px] font-semibold tracking-[0.2em] text-primary-ink uppercase">
          {data.ownOffer ? 'Your gift' : 'The gift they arrive with'}
        </p>
        <p class="mt-1.5 font-display text-lg leading-snug text-balance italic">
          {data.offerDescription}
        </p>
        {#if data.promoCode}
          <p class="mt-3 text-sm text-muted-foreground">
            Code at checkout
            <span
              class="ms-1.5 rounded-md bg-card px-2 py-1 font-mono text-base font-semibold tracking-wider text-foreground"
              >{data.promoCode}</span
            >
          </p>
        {/if}
      </div>
    </header>

    <div class="border-t border-dashed px-6 py-7 sm:px-10">
      <p class="mb-4 flex items-center justify-center gap-2 text-sm font-semibold text-primary-ink">
        <span
          class="flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground"
        >
          <CheckIcon class="size-3.5" />
        </span>
        Three things just happened
      </p>
      <ul class="flex flex-col gap-4">
        {#each consequences as { icon: Icon, title, copy } (title)}
          <li class="flex items-start gap-3">
            <span
              class="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary-ink"
            >
              <Icon class="size-4" />
            </span>
            <div class="min-w-0">
              <p class="text-sm font-semibold">{title}</p>
              <p class="mt-0.5 text-sm leading-relaxed text-pretty text-muted-foreground">{copy}</p>
            </div>
          </li>
        {/each}
      </ul>
      <!-- The demo restaurant sends neither follow-up — a demo click is
           anyone's, and mailing review requests off those would mail strangers
           (functional spec §8). The previews are how they are shown instead. -->
      <p
        class="mt-5 border-t border-dashed pt-4 text-xs leading-relaxed text-pretty text-muted-foreground"
      >
        Neither follow-up is actually sent during the demo — you have already read both on the
        <a href="/demo/messages" class="underline underline-offset-2 hover:text-foreground">
          messages page</a
        >.
      </p>
    </div>

    <div class="flex flex-col items-center gap-3 border-t px-6 pt-6 pb-8 sm:px-10">
      <Button href="/demo/dashboard" size="lg" class="w-full rounded-full">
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
  </article>
</GuestPage>
