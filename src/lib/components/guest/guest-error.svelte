<script lang="ts">
  import { page } from '$app/state';
  import Seo from '$lib/components/seo.svelte';
  import GuestPage from './guest-page.svelte';
  import MenuRule from './menu-rule.svelte';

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
    notFound ? (page.error?.message ?? 'That page isn’t here') : 'Something went wrong'
  );
</script>

<Seo title={notFound ? 'Link not available' : 'Something went wrong'} description="" noindex />

<GuestPage>
  <section class="paper-card px-6 py-10 text-center sm:px-10">
    <h1 class="font-display text-3xl leading-tight text-balance">{heading}</h1>
    <MenuRule class="mx-auto my-6 max-w-40" />
    <p class="text-base leading-relaxed text-pretty text-muted-foreground">
      {notFound
        ? notFoundHint
        : 'The page didn’t load this time. Try again in a minute — nothing you did caused it.'}
    </p>
  </section>
</GuestPage>
