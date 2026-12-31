<script lang="ts">
  import { page } from '$app/state';
  import { Button } from '#lib/components/ui/button/index.js';
  import { referralUrl } from '#lib/guest-links.js';
  import CheckIcon from '@lucide/svelte/icons/check';
  import ShareIcon from '@lucide/svelte/icons/share-2';

  /**
   * The guest's own referral link, offered once their gift is spent: the reward first, then the
   * button, filled in the ink as the screen's lamp. The phone's share sheet where there is one,
   * the clipboard where not. Guest pages carry no toaster, so the outcome is said on the button
   * and in the status line.
   */
  let {
    code,
    reward,
    restaurantName,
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
  let copyTimer: ReturnType<typeof setTimeout> | undefined;

  async function share() {
    failed = false;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: restaurantName,
          text: `Join the ${restaurantName} VIP list and get a welcome gift.`,
          url,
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
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => (copied = false), 2000);
  }
</script>

<section class="paper-card mt-4 flex flex-col gap-4 p-5" aria-labelledby="refer-heading">
  <div class="flex flex-col gap-1.5">
    <h2 id="refer-heading" class="text-lg leading-snug font-bold text-balance">
      Give a friend a welcome gift
    </h2>
    <p class="text-small leading-snug text-balance text-muted-foreground">
      When they use it, you get {reward}.
    </p>
  </div>
  <!-- A link to the guest's own `/r/` page without scripts; the share sheet with them. -->
  <Button
    href={url}
    data-sveltekit-preload-data={false}
    size="guest"
    class="w-full"
    onclick={(event: MouseEvent) => {
      event.preventDefault();
      void share();
    }}
  >
    {#if copied}
      <CheckIcon data-icon="inline-start" />
      Link copied
    {:else}
      <ShareIcon data-icon="inline-start" />
      Refer a friend
    {/if}
  </Button>
  <!-- Always mounted, so the copy is announced as well as shown on the button. -->
  <p role="status" class={failed ? 'text-center text-caption text-muted-foreground' : 'sr-only'}>
    {#if failed}
      Could not copy. Your link is <span class="break-all">{url}</span>
    {:else if copied}
      Link copied
    {/if}
  </p>
</section>
