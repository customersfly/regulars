<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import DemoStepper from '$lib/components/demo/demo-stepper.svelte';
  import GuestPage from '$lib/components/guest/guest-page.svelte';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import MenuRule from '$lib/components/guest/menu-rule.svelte';
  import { Button } from '$lib/components/ui/button';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
</script>

<!-- Where the demo's tracked offer links land (the demo restaurant's
     `orderingUrl` points here). A real restaurant's guests land on its real
     online-ordering site; the fictional Trattoria Sole has none, so this page
     stands in for it and narrates what just happened: the click was recorded,
     and the guest is now where they place the order. -->

<Seo title="Trattoria Sole — order online" description="The demo's stand-in ordering site." />

<GuestPage>
  {#snippet stepper()}
    <DemoStepper step={3} tone="paper" />
  {/snippet}

  <p class="mb-6 text-center text-sm text-muted-foreground">
    This is where your own online-ordering site opens. Trattoria Sole is fictional, so this page
    stands in for it.
  </p>

  <article class="paper-card overflow-hidden text-center">
    <header class="px-6 pt-9 pb-7 sm:px-10">
      <BrandMark name="Trattoria Sole" logoKey={null} class="mx-auto mb-5 size-16" />
      <p class="mb-3 text-[11px] font-semibold tracking-[0.3em] text-primary-ink uppercase">
        Trattoria Sole
      </p>
      <h1 class="font-display text-2xl leading-tight text-balance sm:text-3xl">Order online</h1>
      <MenuRule class="mx-auto my-5 max-w-32" />
      <p class="font-display text-xl leading-snug text-balance text-primary-ink italic sm:text-2xl">
        Your guest just arrived here from their offer — with code
        <span class="font-mono not-italic">TIRAMISU</span> ready to use at checkout.
      </p>
    </header>

    <div class="flex flex-col items-center gap-4 px-6 pb-8 sm:px-10">
      <p class="text-sm text-muted-foreground">
        That click was just recorded: the dashboard counts it, the reminder for this guest is
        switched off, and the review request follows in a day or two.
      </p>
      <Button href="/demo" size="lg" class="rounded-full px-7">
        Back to the walkthrough
        <ArrowRightIcon />
      </Button>
    </div>
  </article>
</GuestPage>
