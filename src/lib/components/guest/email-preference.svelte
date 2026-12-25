<script lang="ts">
  import { tick } from 'svelte';
  import Seo from '#lib/components/seo.svelte';
  import { Button } from '#lib/components/ui/button/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import { resubscribePath, signupPath } from '#lib/guest-links.js';
  import GuestPage from './guest-page.svelte';
  import Masthead from './masthead.svelte';
  import { setEmailPreference } from './email-preference.remote';

  /**
   * `/unsubscribe` and `/resubscribe`: one question about the email list on the restaurant's
   * own paper, asked on GET (link scanners open links) and answered by a POST. Email only:
   * texts answer to STOP, which the footnote says, so nobody leaves thinking this covered both.
   */
  let {
    direction,
    token,
    subscribed,
    restaurantName,
    restaurantSlug,
    logoKey,
    accent,
  }: {
    direction: 'unsubscribe' | 'resubscribe';
    /** The link's token, from its query string. */
    token: string;
    /** Whether the guest is on the email list as the page loaded. */
    subscribed: boolean;
    restaurantName: string;
    restaurantSlug: string;
    logoKey: string | null;
    accent: string | null;
  } = $props();

  let headingElement = $state<HTMLElement | null>(null);
  let leaving = $derived(direction === 'unsubscribe');
  let done = $derived(setEmailPreference.result?.done === direction);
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
  // A short name is kept on one line, so the button never splits "Hearth & Barley" across two;
  // a long one may still wrap, or it would overflow a phone.
  let keptName = $derived(
    restaurantName.length <= 20 ? restaurantName.replaceAll(' ', '\u00a0') : restaurantName,
  );
  // Once settled, the way on: back onto the list with the same token, so a mis-tap is one tap
  // to undo; or the VIP page, since confirming restores the subscription and nothing else.
  let next = $derived(
    leaving
      ? { href: resubscribePath(token), label: 'Changed your mind? Stay on the list' }
      : { href: signupPath(restaurantSlug), label: `Go to the ${keptName} VIP page` },
  );
</script>

<Seo
  title={leaving ? 'Unsubscribe' : 'Resubscribe'}
  description="Manage your email preferences."
  noindex
/>

<GuestPage {accent}>
  <Masthead name={restaurantName} {logoKey} size="sm" />

  <section class="paper-card mt-6 flex flex-col gap-3.5 px-5 py-6">
    <!-- Focused when the answer arrives: the button it replaces is gone, so this is where the
         result is read out and where a keyboard carries on from. -->
    <h1
      bind:this={headingElement}
      tabindex="-1"
      class="font-display text-[2.25rem] text-balance outline-none"
    >
      {heading}
    </h1>
    <p class="text-small leading-normal text-pretty text-muted-foreground">{body}</p>

    {#if settled}
      <Button
        href={next.href}
        size="guest"
        variant="guest-outline"
        class="h-auto min-h-13 py-3 text-center text-balance whitespace-normal"
      >
        {next.label}
      </Button>
    {:else}
      <form
        {...setEmailPreference.enhance(async ({ submit }) => {
          if (await submit()) {
            await tick();
            headingElement?.focus();
          }
        })}
      >
        <input {...setEmailPreference.fields.token.as('hidden', token)} />
        <input {...setEmailPreference.fields.direction.as('hidden', direction)} />
        <Button type="submit" size="guest" class="w-full" pending={setEmailPreference.pending > 0}>
          {#if setEmailPreference.pending}<Spinner />{/if}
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
