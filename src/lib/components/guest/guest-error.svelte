<script lang="ts">
  import { page } from '$app/state';
  import Seo from '#lib/components/seo.svelte';
  import Logo from '#lib/assets/logo.svelte';
  import GuestPage from './guest-page.svelte';

  /**
   * A guest route that failed, drawn on the guest's paper.
   *
   * The guest arrived holding a restaurant's card or message, so the page must
   * not turn into CustomersFly's sales site — no demo pill, no footer, no
   * "back to home" that means our home. For a load that could not even find the
   * restaurant there is nothing to brand it with, so it stays neutral paper and
   * says what the guest can actually do next.
   */
  let { notFoundHint }: { notFoundHint: string } = $props();

  let notFound = $derived(page.status === 404);
  let heading = $derived(
    notFound ? (page.error?.message ?? 'That page isn’t here') : 'This page didn’t load'
  );
</script>

<Seo title={notFound ? 'Link not available' : 'This page didn’t load'} description="" noindex />

<GuestPage>
  <!-- No restaurant to print in its ink, so the mark sits in a plain grey disc. -->
  <section class="flex flex-col items-center gap-4 pt-16 text-center">
    <div class="flex size-30 items-center justify-center rounded-full bg-muted">
      <Logo mono class="size-14 text-muted-foreground" />
    </div>
    <h1 class="font-display text-[2.25rem] text-balance">{heading}</h1>
    <p class="text-base leading-relaxed text-pretty text-muted-foreground">
      {notFound
        ? notFoundHint
        : 'The page didn’t load this time. Try again in a minute. Nothing you did caused it.'}
    </p>
  </section>
</GuestPage>
