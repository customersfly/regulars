<script lang="ts">
  import { tick } from 'svelte';
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import Seo from '#lib/components/seo.svelte';
  import { Button } from '#lib/components/ui/button/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import { resubscribePath, signupPath } from '#lib/guest-links.js';
  import GuestMasthead from './guest-masthead.svelte';
  import GuestPage from './guest-page.svelte';

  /**
   * `/unsubscribe` and `/resubscribe`: one question about the email list, on the
   * restaurant's own paper, confirmed by a POST. Email only; texts answer to
   * STOP, which the footnote says, so nobody leaves thinking this covered both.
   */
  let {
    direction,
    subscribed,
    done,
    restaurantName,
    restaurantSlug,
    logoKey,
    accent
  }: {
    direction: 'unsubscribe' | 'resubscribe';
    /** Whether the guest is on the email list as the page loaded. */
    subscribed: boolean;
    /** The form went through. */
    done: boolean;
    restaurantName: string;
    restaurantSlug: string;
    logoKey: string | null;
    accent: string | null;
  } = $props();

  let submitting = $state(false);
  let headingElement = $state<HTMLElement | null>(null);
  let leaving = $derived(direction === 'unsubscribe');
  /** Nothing left to ask: the change went through, or the list already agrees. */
  let settled = $derived(done || subscribed !== leaving);

  let heading = $derived.by(() => {
    if (leaving) return settled ? 'You’re unsubscribed' : `Stop emails from ${restaurantName}?`;
    if (done) return 'You’re back on the list';
    return settled ? 'You’re already on the list' : `Get emails from ${restaurantName} again?`;
  });
  let body = $derived.by(() => {
    if (leaving) {
      return settled
        ? `${restaurantName} won’t email you again.`
        : 'You won’t get any more emails from them. You can join again whenever you like.';
    }
    if (done) return `${restaurantName} can email you again.`;
    return settled
      ? `You’re on the ${restaurantName} list. There’s nothing to confirm.`
      : `Tap below and ${restaurantName} can email you again.`;
  });
  // Once settled, the way on: back onto the list with the same token, so a
  // mis-tap is one tap to undo; or the VIP page, since confirming restores the
  // subscription and nothing else.
  let token = $derived(page.url.searchParams.get('token') ?? '');
  let next = $derived(
    leaving
      ? token
        ? { href: resubscribePath(token), label: 'Changed your mind? Stay on the list' }
        : null
      : { href: signupPath(restaurantSlug), label: `Go to the ${restaurantName} VIP page` }
  );
</script>

<Seo
  title={leaving ? 'Unsubscribe' : 'Resubscribe'}
  description="Manage your email preferences."
  noindex
/>

<GuestPage {accent}>
  <GuestMasthead name={restaurantName} {logoKey} size="sm" />

  <section class="paper-card mt-6 flex flex-col gap-3.5 px-5 py-6">
    <!-- Focused when the answer arrives: the button it replaces is gone, so this
         is where the result is read out and where a keyboard carries on from. -->
    <h1
      bind:this={headingElement}
      tabindex="-1"
      class="font-display text-[2.25rem] text-balance outline-none"
    >
      {heading}
    </h1>
    <p class="text-small leading-normal text-pretty text-muted-foreground">{body}</p>

    {#if settled}
      {#if next}
        <Button
          href={next.href}
          size="guest"
          variant="guest-outline"
          class="h-auto min-h-13 py-3 text-center text-balance whitespace-normal"
        >
          {next.label}
        </Button>
      {/if}
    {:else}
      <form
        method="post"
        use:enhance={() => {
          submitting = true;
          return async ({ result, update }) => {
            submitting = false;
            await update();
            await tick();
            if (result.type === 'success') headingElement?.focus();
          };
        }}
      >
        <Button type="submit" size="guest" class="w-full" pending={submitting}>
          {#if submitting}<Spinner />{/if}
          {leaving ? 'Unsubscribe from emails' : 'Yes, email me again'}
        </Button>
      </form>
    {/if}
  </section>

  <p class="mt-4 px-3 text-center text-caption leading-normal text-muted-foreground">
    {#if leaving}
      This covers emails. To stop texts, reply
      <strong class="font-semibold text-foreground">STOP</strong> to any message.
    {:else}
      This covers emails. Texts are managed by replying
      <strong class="font-semibold text-foreground">STOP</strong> or
      <strong class="font-semibold text-foreground">START</strong> to any message.
    {/if}
  </p>
</GuestPage>
