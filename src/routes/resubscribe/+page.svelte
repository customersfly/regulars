<script lang="ts">
  import { enhance } from '$app/forms';
  import Seo from '$lib/components/seo.svelte';
  import GuestPage from '$lib/components/guest/guest-page.svelte';
  import BrandMark from '$lib/components/guest/brand-mark.svelte';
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
  {#if data.status !== 'not-found'}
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
  {/if}

  <section
    class={['paper-card flex flex-col gap-3.5 px-5 py-6', data.status !== 'not-found' && 'mt-7']}
  >
    <h1 class="font-display text-[2rem] text-balance">{heading}</h1>
    <p class="text-[15px] leading-normal text-pretty text-muted-foreground">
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
      {#if !subscribed}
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
            Yes, email me again
          </Button>
        </form>
      {:else}
        <!-- The confirmation only restores the subscription; the welcome
             offer is the VIP page's job, so point them back at it rather
             than issuing one from an email link. -->
        <a
          href="/{data.restaurantSlug}/vip"
          class="inline-flex min-h-13 items-center justify-center rounded-[0.875rem] border-2 border-primary px-6 text-center text-base font-bold text-primary-ink"
        >
          Go to the {data.restaurantName} VIP page
        </a>
      {/if}
    {/if}
  </section>

  {#if data.status !== 'not-found'}
    <!-- The same split /unsubscribe spells out, from the other side:
         this page is email only, and texts are governed by STOP. -->
    <p class="mt-4 px-3 text-center text-[13px] leading-normal text-muted-foreground">
      This covers emails. Texts are managed by replying
      <strong class="font-semibold text-foreground">STOP</strong> or
      <strong class="font-semibold text-foreground">START</strong> to any message.
    </p>
  {/if}
</GuestPage>
