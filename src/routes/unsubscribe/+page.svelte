<script lang="ts">
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import Seo from '$lib/components/seo.svelte';
  import GuestPage from '$lib/components/guest/guest-page.svelte';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import MenuRule from '$lib/components/guest/menu-rule.svelte';
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import type { ActionData, PageData } from './$types';

  /**
   * The email opt-out, on the restaurant's own paper. The guest reached it
   * from that restaurant's mail, so it is a guest page (the root layout's
   * GUEST_ROUTES) and never CustomersFly's sales site.
   */
  let { data, form }: { data: PageData; form: ActionData } = $props();

  let submitting = $state(false);
  let unsubscribed = $derived(form?.done || data.status === 'already');
  // The same token carries the way back, so a mis-tap is one tap to undo.
  let token = $derived(page.url.searchParams.get('token') ?? '');
</script>

<Seo title="Unsubscribe" description="Manage your email preferences." noindex />

<GuestPage accent={data.status === 'not-found' ? null : data.accent}>
  <section class="paper-card px-6 py-10 text-center sm:px-10">
    {#if data.status === 'not-found'}
      <h1 class="font-display text-3xl leading-tight text-balance">This link doesn’t work</h1>
      <MenuRule class="mx-auto my-6 max-w-40" />
      <p class="text-base leading-relaxed text-pretty text-muted-foreground">
        It may be incomplete. Some mail apps cut long links short. Open the unsubscribe link in a
        recent email from the restaurant instead, or reply
        <strong class="font-semibold text-foreground">STOP</strong> to any of its texts.
      </p>
    {:else}
      <BrandMark
        name={data.restaurantName}
        logoKey={data.logoKey}
        size="xl"
        class="mx-auto mb-6"
      />
      <h1 class="font-display text-3xl leading-tight text-balance">
        {unsubscribed ? 'You’re unsubscribed' : `Stop emails from ${data.restaurantName}?`}
      </h1>
      <MenuRule class="mx-auto my-6 max-w-40" />
      <p class="text-base leading-relaxed text-pretty text-muted-foreground">
        {unsubscribed
          ? `${data.restaurantName} won’t email you again.`
          : 'You won’t get any more emails from them. You can join again whenever you like.'}
      </p>

      <div class="mt-7 flex flex-col items-center gap-4">
        {#if !unsubscribed}
          <form
            method="post"
            class="w-full"
            use:enhance={() => {
              submitting = true;
              return async ({ update }) => {
                submitting = false;
                await update();
              };
            }}
          >
            <Button type="submit" class="h-12 w-full rounded-full text-base" disabled={submitting}>
              {#if submitting}<Spinner />{/if}
              Unsubscribe from emails
            </Button>
          </form>
        {:else if token}
          <a
            href="/resubscribe?token={encodeURIComponent(token)}"
            class="text-sm font-medium text-foreground underline decoration-primary-ink/40 decoration-2 underline-offset-4 hover:decoration-primary-ink"
          >
            Changed your mind? Stay on the list
          </a>
        {/if}
      </div>

      <!-- Texts are stopped by replying STOP, not from here — say so, rather
           than let someone leave assuming this page covered both. -->
      <p class="mt-8 border-t pt-5 text-sm text-muted-foreground">
        This covers emails. To stop texts, reply
        <strong class="font-semibold text-foreground">STOP</strong> to any message.
      </p>
    {/if}
  </section>
</GuestPage>
