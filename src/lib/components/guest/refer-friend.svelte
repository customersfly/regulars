<script lang="ts">
  import { page } from '$app/state';
  import { referralUrl } from '$lib/referral-link';
  import CheckIcon from '@lucide/svelte/icons/check';
  import ShareIcon from '@lucide/svelte/icons/share-2';

  /**
   * The guest's own referral link, offered once their gift is spent. The phone's
   * share sheet where there is one, the clipboard where there is not. Guest
   * routes carry no toaster, so the outcome is said on the button and under it.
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

  // The "Link copied" reset, cleared if the page goes before it fires.
  let timer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(timer));

  async function share() {
    failed = false;
    // Feature-tested here, not at render: the server has no navigator, and the
    // answer would differ between the two passes.
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: restaurantName,
          text: `Join the ${restaurantName} VIP list and get a welcome gift.`,
          url
        });
      } catch (e) {
        // Closing the sheet is not a failure; anything else falls through to the copy.
        if (e instanceof DOMException && e.name === 'AbortError') return;
        await copy();
      }
      return;
    }
    await copy();
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      failed = true;
      return;
    }
    copied = true;
    clearTimeout(timer);
    timer = setTimeout(() => (copied = false), 2000);
  }
</script>

<div class="mt-3 flex flex-col gap-2">
  <button
    type="button"
    onclick={share}
    class="flex min-h-13 w-full items-center justify-center gap-2 rounded-[0.875rem] border-2 border-primary px-6 text-base font-bold text-primary-ink"
  >
    {#if copied}
      <CheckIcon class="size-5" aria-hidden="true" />
      Link copied
    {:else}
      <ShareIcon class="size-5" aria-hidden="true" />
      Refer a friend
    {/if}
  </button>
  <p class="px-3 text-center text-[13px] leading-snug text-muted-foreground" aria-live="polite">
    {#if failed}
      Could not copy. Your link is {url}
    {:else}
      Share your link. When a friend uses their welcome gift, you get {reward}.
    {/if}
  </p>
</div>
