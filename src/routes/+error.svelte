<script lang="ts">
  // A full-page request that fails inside `handle` (the hook's 403) never gets
  // here: SvelteKit answers it with `src/error.html`, which repeats this look by
  // hand. Change one, change both.
  import { page } from '$app/state';
  import Seo from '$lib/components/seo.svelte';
  import { Button } from '$lib/components/ui/button';
  import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';

  let notFound = $derived(page.status === 404);
  let title = $derived(notFound ? 'Nothing at this address' : 'Something went wrong');
  let description = $derived(
    notFound
      ? 'The address may be mistyped, or the page may have moved. If you followed a link from a restaurant, ask them for a fresh one.'
      : page.error?.message || 'The page did not load this time. Try again in a moment.'
  );

  // Opened from a bookmark or a pasted link there is no page to go back to.
  function goBack() {
    if (history.length > 1) history.back();
    else location.assign('/');
  }
</script>

<Seo {title} description="CustomersFly error page." />

<section class="flex flex-1 items-center">
  <div class="mx-auto flex w-full max-w-2xl flex-col items-center gap-6 px-6 py-20 text-center">
    <p class="font-display text-[clamp(6rem,22vw,11rem)] text-muted-foreground">
      {page.status}
    </p>

    <h1 class="font-display text-[2rem] text-balance sm:text-[2.75rem]">{title}</h1>

    <p class="max-w-md text-[1.0625rem] leading-[1.55] text-pretty text-muted-foreground">
      {description}
    </p>

    <div class="mt-2 flex flex-wrap items-center justify-center gap-2.5">
      <Button href="/" variant="cta" size="cta">Back to home</Button>
      <Button variant="cta-outline" size="cta" onclick={goBack}>
        <ArrowLeftIcon />
        Go back
      </Button>
    </div>
  </div>
</section>
