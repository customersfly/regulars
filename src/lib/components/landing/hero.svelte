<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';

  // Assembled the way `welcomeOfferSms` assembles it, at real length: the
  // caption says it fits one text, which is only true at this length.
  const welcomeSms =
    'Trattoria Sole VIP: Free tiramisu on your next order. Code: TIRAMISU customersfly.com/go/K3xQ8vLm Reply STOP to opt out';
</script>

<!--
  The charcoal block with one flat amber disc. On a wide screen the welcome text
  sits on the disc, which is why its captions turn to the lamp's own ink there;
  narrow, the disc stays a corner and the group drops into the flow, where the
  block's ink reads them. Nothing is blurred, tinted or lifted.
-->
<section class="px-4 pb-10 sm:px-6 lg:px-10">
  <div
    class="relative mx-auto flex w-full max-w-7xl flex-col justify-end gap-8 overflow-hidden rounded-[2rem] bg-foreground px-6 py-10 text-background sm:px-10 sm:py-14 lg:min-h-[40rem] lg:px-16 lg:py-18"
  >
    <!-- Narrow, the disc is a corner the text starts below; wide, it is the
         surface the welcome text sits on. Either way no line runs across its edge. -->
    <div
      class="pointer-events-none absolute -top-20 -right-20 size-48 rounded-full bg-primary lg:-top-40 lg:-right-32 lg:size-[38rem]"
      aria-hidden="true"
    ></div>

    <div
      class="relative mt-24 flex w-full max-w-80 flex-col gap-1.5 sm:mt-0 lg:absolute lg:top-24 lg:right-18 lg:text-primary-foreground"
    >
      <p class="pl-3.5 text-[0.8125rem] font-bold">Trattoria Sole &middot; text message</p>
      <div class="flex items-end gap-1.5">
        <svg
          class="mb-0 size-3.5 shrink-0 text-card"
          viewBox="0 0 14 14"
          aria-hidden="true"
          fill="currentColor"
        >
          <path d="M14 0v14C8 14 3 12 0 8c6 0 11-3 14-8z" />
        </svg>
        <p
          class="rounded-[1.25rem] rounded-bl-md bg-card px-4 py-3.5 text-[0.9375rem] leading-relaxed text-card-foreground shadow-hard"
        >
          {welcomeSms}
        </p>
      </div>
      <p class="pl-5 text-[0.8125rem]">Sent at signup. Fits in one text.</p>
    </div>

    <h1
      class="relative max-w-3xl font-display text-[clamp(2.75rem,8.5vw,6.5rem)] leading-[0.88] text-balance"
    >
      Turn first-time guests into regulars.
    </h1>

    <div
      class="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-end lg:gap-12"
    >
      <p class="max-w-[34ch] text-lg leading-relaxed text-pretty opacity-85 sm:text-xl">
        A card on the table collects the guest. An offer by email and text brings them back. One
        tracked link shows you who tapped it.
      </p>

      <div class="flex shrink-0 flex-wrap items-center gap-4">
        <Button href="/contact" variant="cta" size="cta">
          Talk to us
          <ArrowRightIcon />
        </Button>
        <a class="px-2 font-display text-[1.0625rem]" href="#how-it-works">See the loop</a>
      </div>
    </div>
  </div>
</section>
