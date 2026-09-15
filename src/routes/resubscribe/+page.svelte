<script lang="ts">
  import { enhance } from '$app/forms';
  import Seo from '$lib/components/seo.svelte';
  import GuestPage from '$lib/components/guest/guest-page.svelte';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
  import MenuRule from '$lib/components/guest/menu-rule.svelte';
  import { Button } from '$lib/components/ui/button';
  import { Spinner } from '$lib/components/ui/spinner';
  import type { ActionData, PageData } from './$types';

  /** The mirror of /unsubscribe, on the same guest paper. */
  let { data, form }: { data: PageData; form: ActionData } = $props();

  let submitting = $state(false);
  let subscribed = $derived(form?.done || data.status === 'already');

  let heading = $derived(
    data.status === 'not-found'
      ? 'This link doesn’t work'
      : form?.done
        ? 'You’re back on the list'
        : data.status === 'already'
          ? 'You’re already on the list'
          : `Get emails from ${data.restaurantName} again?`
  );
</script>

<Seo title="Resubscribe" description="Manage your email preferences." noindex />

<GuestPage accent={data.status === 'not-found' ? null : data.accent}>
  <section class="paper-card px-6 py-10 text-center sm:px-10">
    {#if data.status !== 'not-found'}
      <BrandMark
        name={data.restaurantName}
        logoKey={data.logoKey}
        size="xl"
        class="mx-auto mb-6"
      />
    {/if}
    <h1 class="font-display text-3xl leading-tight text-balance">{heading}</h1>
    <MenuRule class="mx-auto my-6 max-w-40" />
    <p class="text-base leading-relaxed text-pretty text-muted-foreground">
      {#if data.status === 'not-found'}
        It may be incomplete. Some mail apps cut long links short. Open the link in the email again.
      {:else if form?.done}
        {data.restaurantName} can email you again.
      {:else if data.status === 'already'}
        You’re on the {data.restaurantName} list. There’s nothing to confirm.
      {:else}
        Tap below and {data.restaurantName} can email you again.
      {/if}
    </p>

    {#if data.status !== 'not-found'}
      <div class="mt-7 flex flex-col items-center gap-4">
        {#if !subscribed}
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
              Yes, email me again
            </Button>
          </form>
        {:else}
          <!-- The confirmation only restores the subscription; the welcome
               offer is the VIP page's job, so point them back at it rather
               than issuing one from an email link. -->
          <a
            href="/{data.restaurantSlug}/vip"
            class="text-sm font-medium text-foreground underline decoration-primary-ink/40 decoration-2 underline-offset-4 hover:decoration-primary-ink"
          >
            Go to the {data.restaurantName} VIP page
          </a>
        {/if}
      </div>

      <!-- The same split /unsubscribe spells out, from the other side:
           this page is email only, and texts are governed by STOP. -->
      <p class="mt-8 border-t pt-5 text-sm text-muted-foreground">
        This covers emails. Texts are managed by replying
        <strong class="font-semibold text-foreground">STOP</strong> or
        <strong class="font-semibold text-foreground">START</strong> to any message.
      </p>
    {/if}
  </section>
</GuestPage>
