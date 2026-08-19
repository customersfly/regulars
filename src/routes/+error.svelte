<script lang="ts">
  // An error raised inside `handle` (the hook's 403 on /admin, for one) does
  // not reach this component on a full-page request: SvelteKit answers it with
  // `src/error.html`, which repeats this look by hand. Only a client-side
  // navigation gets here, from the JSON the same error becomes for a data
  // request. Change one, change both (decisions.md §36).
  import { page } from '$app/state';
  import Seo from '$lib/components/seo.svelte';
  import { Button } from '$lib/components/ui/button';
  import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
  import HouseIcon from '@lucide/svelte/icons/house';

  let notFound = $derived(page.status === 404);
  let title = $derived(notFound ? 'Page not found' : 'Something went wrong');
  let description = $derived(
    notFound
      ? 'This page seems to have flown off somewhere. Check the address, or head back to the homepage.'
      : page.error?.message || 'An unexpected error occurred. Please try again in a moment.'
  );
</script>

<Seo {title} description="CustomersFly error page." />

<section class="relative flex flex-1 items-center overflow-hidden">
  <!-- warm ambient background -->
  <div class="pointer-events-none absolute inset-0" aria-hidden="true">
    <div class="absolute -top-32 -right-40 size-144 rounded-full bg-primary/10 blur-3xl"></div>
    <div
      class="absolute -bottom-40 -left-48 size-112 rounded-full bg-accent/60 blur-3xl dark:bg-accent/25"
    ></div>
    <div
      class="absolute inset-0 bg-[radial-gradient(var(--color-border)_1px,transparent_1px)] mask-[radial-gradient(ellipse_70%_60%_at_50%_45%,black,transparent)] bg-size-[28px_28px] opacity-[0.5]"
    ></div>
  </div>

  <div
    class="relative mx-auto flex w-full max-w-2xl flex-col items-center gap-6 px-6 py-20 text-center"
  >
    <p
      class="font-display text-[clamp(5rem,18vw,9rem)] leading-none font-semibold tracking-tight text-primary-ink/90"
    >
      {page.status}
    </p>

    <h1 class="font-display text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
      {title}
    </h1>

    <p class="max-w-md text-lg leading-relaxed text-pretty text-muted-foreground">
      {description}
    </p>

    <div class="mt-2 flex flex-wrap items-center justify-center gap-3">
      <Button
        href="/"
        class="h-12 rounded-full px-6 text-base shadow-lg shadow-primary/25 transition-shadow hover:shadow-xl hover:shadow-primary/30"
      >
        <HouseIcon />
        Back to home
      </Button>
      <Button
        variant="ghost"
        class="h-12 rounded-full px-5 text-base text-muted-foreground"
        onclick={() => history.back()}
      >
        <ArrowLeftIcon />
        Go back
      </Button>
    </div>
  </div>
</section>
