<script lang="ts">
  import { page } from '$app/state';
  import { Button } from '$lib/components/ui/button';
  import { referralUrl } from '$lib/guest-links';
  import CheckIcon from '@lucide/svelte/icons/check';
  import ShareIcon from '@lucide/svelte/icons/share-2';

  /**
   * The guest's own referral link, offered once their gift is spent: the
   * phone's share sheet where there is one, the clipboard where there is not.
   * Guest pages carry no toaster, so the outcome is said on the button and under it.
   */
  let {
    code,
    reward,
    restaurantName
  }: {
    /** The guest's code; the link is built on this page's own origin. */
    code: string;
    /** What a friend's visit earns, as the owner wrote it. */
    reward: string;
    restaurantName: string;
  } = $props();

  let url = $derived(referralUrl(page.url.origin, code));
  let copied = $state(false);
  let failed = $state(false);

  async function share() {
    failed = false;
    // Asked on tap: the server has no navigator.
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: restaurantName,
          text: `Join the ${restaurantName} VIP list and get a welcome gift.`,
          url
        });
        return;
      } catch (e) {
        // Closing the sheet is not a failure; anything else falls through to the copy.
        if (e instanceof DOMException && e.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      failed = true;
      return;
    }
    copied = true;
    setTimeout(() => (copied = false), 2000);
  }
</script>

<div class="mt-3 flex flex-col gap-2">
  <Button size="guest" variant="guest-outline" class="w-full" onclick={share}>
    {#if copied}
      <CheckIcon class="size-5" data-icon="inline-start" />
      Link copied
    {:else}
      <ShareIcon class="size-5" data-icon="inline-start" />
      Refer a friend
    {/if}
  </Button>
  <p class="px-3 text-center text-caption leading-snug text-muted-foreground" aria-live="polite">
    {#if failed}
      Could not copy. Your link is <span class="break-all">{url}</span>
    {:else}
      Share your link. When a friend uses their welcome gift, you get {reward}.
    {/if}
  </p>
</div>
