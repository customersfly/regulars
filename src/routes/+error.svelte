<script lang="ts">
  // An error raised inside `handle` (the hook's 403 on /admin, for one) does
  // not reach this component on a full-page request: SvelteKit answers it with
  // `src/error.html`, which repeats this look by hand. Only a client-side
  // navigation gets here, from the JSON the same error becomes for a data
  // request. Change one, change both.
  import { page } from '$app/state';
  import Seo from '$lib/components/seo.svelte';
  import { Button } from '$lib/components/ui/button';
  import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
  import HouseIcon from '@lucide/svelte/icons/house';

  let notFound = $derived(page.status === 404);
  let title = $derived(notFound ? 'Nothing at this address' : 'Something went wrong');
  // Said plainly. The pun it replaced ("flown off somewhere") was the one line
  // on the page with nothing to act on.
  let description = $derived(
    notFound
      ? 'The address may be mistyped, or the page may have moved. If you followed a link from a restaurant, ask them for a fresh one.'
      : page.error?.message || 'The page did not load this time. Try again in a moment.'
  );

  // Opened directly — from a bookmark or a pasted link — there is no page to go
  // back to, and `history.back()` silently did nothing.
  function goBack() {
    if (history.length > 1) history.back();
    else location.assign('/');
  }
</script>

<Seo {title} description="CustomersFly error page." />

<section class="relative flex flex-1 items-center overflow-hidden">
  <div
    class="relative mx-auto flex w-full max-w-2xl flex-col items-center gap-6 px-6 py-20 text-center"
  >
    <!-- The lamp as a disc behind an ink number: amber on the light ground fails
         as text, so the number stays charcoal and the disc is the decoration.
         The disc is sized in `em`, off the number, exactly as error.html does
         it, and the box is the disc's own height so the heading below clears it:
         white type on the lamp is 1.3:1 and the dark theme would land there. -->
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

    <p class="max-w-md text-[1.0625rem] leading-[1.55] text-pretty text-muted-foreground">
      {description}
    </p>

    <div class="mt-2 flex flex-wrap items-center justify-center gap-2.5">
      <Button
        href="/"
        variant="cta-inverse"
        size="cta"
        class="h-12 px-6 text-background dark:text-background"
      >
        <HouseIcon />
        Back to home
      </Button>
      <Button
        variant="outline"
        size="cta"
        class="h-12 border-2 border-border bg-transparent px-6 font-bold dark:bg-transparent"
        onclick={goBack}
      >
        <ArrowLeftIcon />
        Go back
      </Button>
    </div>
  </div>
</section>
