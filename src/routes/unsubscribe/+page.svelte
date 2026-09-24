<script lang="ts">
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import Seo from '$lib/components/seo.svelte';
  import GuestPage from '$lib/components/guest/guest-page.svelte';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import { resubscribePath } from '$lib/guest-links';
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
  {#if data.status === 'not-found'}
    <section class="paper-card flex flex-col gap-3.5 px-5 py-6">
      <h1 class="font-display text-[2rem] text-balance">This link doesn’t work</h1>
      <p class="text-[15px] leading-normal text-pretty text-muted-foreground">
        It may be incomplete. Some mail apps cut long links short. Open the unsubscribe link in a
        recent email from the restaurant instead, or reply
        <strong class="font-semibold text-foreground">STOP</strong> to any of its texts.
      </p>
    </section>
  {:else}
    <header class="flex flex-col items-center gap-5 text-center">
      <BrandMark
        name={data.restaurantName}
        logoKey={data.logoKey}
        size="xl"
        tone="filled"
        framed={false}
      />
      <p class="font-display text-[2.375rem] text-balance">{data.restaurantName}</p>
    </header>

    <section class="paper-card mt-7 flex flex-col gap-3.5 px-5 py-6">
      <h1 class="font-display text-[2rem] text-balance">
        {unsubscribed ? 'You’re unsubscribed' : `Stop emails from ${data.restaurantName}?`}
      </h1>
      <p class="text-[15px] leading-normal text-pretty text-muted-foreground">
        {unsubscribed
          ? `${data.restaurantName} won’t email you again.`
          : 'You won’t get any more emails from them. You can join again whenever you like.'}
      </p>

      {#if !unsubscribed}
        <form
          method="post"
          use:enhance={() => {
            submitting = true;
            return async ({ update }) => {
              submitting = false;
              await update();
            };
          }}
        >
          <Button type="submit" size="guest" class="w-full" disabled={submitting}>
            {#if submitting}<Spinner />{/if}
            Unsubscribe from emails
          </Button>
        </form>
      {:else if token}
        <a
          href={resubscribePath(token)}
          class="inline-flex min-h-13 items-center justify-center rounded-[0.875rem] border-2 border-primary px-6 text-base font-bold text-primary-ink"
        >
          Changed your mind? Stay on the list
        </a>
      {/if}
    </section>

    <!-- Texts are stopped by replying STOP, not from here — say so, rather
         than let someone leave assuming this page covered both. -->
    <p class="mt-4 px-3 text-center text-[13px] leading-normal text-muted-foreground">
      This covers emails. To stop texts, reply
      <strong class="font-semibold text-foreground">STOP</strong> to any message.
    </p>
  {/if}
</GuestPage>
