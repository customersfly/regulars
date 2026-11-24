<script lang="ts">
  // A full-page request that fails inside `handle` (the hook's 403) never gets
  // here: SvelteKit answers it with `src/error.html`, which repeats this look by
  // hand. Change one, change both.
  import { page } from '$app/state';
  import Seo from '#lib/components/seo.svelte';
  import { Button } from '#lib/components/ui/button/index.js';
  import { CONTACT_EMAIL } from '#lib/constants.js';
  import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
  import HouseIcon from '@lucide/svelte/icons/house';

  let notFound = $derived(page.status === 404);
  let title = $derived(
    notFound
      ? 'Nothing at this address'
      : page.status === 403
        ? 'This page isn’t open to your account'
        : 'This page didn’t load'
  );
  // A 403 carries a sentence written for people (`authorize` in access.ts);
  // anything else may be SvelteKit's own "Internal Error", so it is never shown.
  let description = $derived(
    notFound
      ? 'The address may be mistyped, or the page may have moved. If you followed a link from a restaurant, ask them for a fresh one.'
      : page.status === 403 && page.error?.message
        ? page.error.message
        : 'Try again in a moment. Nothing you did caused it.'
  );

  // Opened from a bookmark or a pasted link there is no page to go back to.
  function goBack() {
    if (history.length > 1) history.back();
    else location.assign('/');
  }
</script>

<Seo {title} description="CustomersFly error page." noindex />

<section class="relative flex flex-1 items-center overflow-hidden">
  <div
    class="relative mx-auto flex w-full max-w-2xl flex-col items-center gap-6 px-6 py-20 text-center"
  >
    <!-- The lamp as a disc behind an ink number: amber on the light ground fails
         as text, so the number stays charcoal and the disc is the decoration.
         The disc is sized in `em`, off the number, exactly as error.html does
         it, and the box is the disc's own height so the heading below clears it. -->
    <div
      class="relative flex h-[1.6em] items-center justify-center font-display text-[clamp(6rem,22vw,11rem)]"
    >
      <span class="absolute size-[1.6em] rounded-full bg-primary" aria-hidden="true"></span>
      <p class="relative leading-[0.85] tracking-[-0.04em] text-primary-foreground">
        {page.status}
      </p>
    </div>

    <h1 class="font-display text-[2rem] leading-[0.95] text-balance sm:text-[2.75rem]">
      {title}
    </h1>

    <p class="max-w-md text-lede leading-[1.55] text-pretty text-muted-foreground">
      {description}
    </p>

    <!-- Two equal doors: stacked full width on a phone, side by side from `sm`. -->
    <div class="mt-2 grid w-full max-w-xs gap-2.5 sm:max-w-md sm:grid-cols-2">
      <Button href="/" variant="cta-charcoal" size="cta" class="h-12 px-6">
        <HouseIcon />
        Back to home
      </Button>
      <Button variant="cta-outline" size="cta" class="h-12 px-6" onclick={goBack}>
        <ArrowLeftIcon />
        Go back
      </Button>
    </div>

    <p class="text-sm text-muted-foreground">
      Still stuck? Email
      <a
        class="font-medium text-foreground underline underline-offset-4"
        href="mailto:{CONTACT_EMAIL}"
      >
        {CONTACT_EMAIL}
      </a>.
    </p>
  </div>
</section>
