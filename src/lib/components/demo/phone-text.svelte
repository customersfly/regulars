<script lang="ts">
  /**
   * A text as the guest receives it: who sent it, then the received bubble. The demo's messages
   * and the landing page's sample share it, so its captions take the parent's ink. `live` makes
   * its link a real one: only the visitor's own message goes anywhere.
   */
  let {
    from,
    body,
    caption,
    live = false,
    class: className,
  }: {
    from: string;
    body: string;
    caption: string;
    live?: boolean;
    class?: string;
  } = $props();

  // The capture group keeps each link in the split: the text before the first, the link, the rest.
  let [before, url, ...after] = $derived(live ? body.split(/(https?:\/\/\S+)/) : [body]);
</script>

<div class={['flex w-full max-w-80 flex-col gap-1.5', className]}>
  <p class="pl-3.5 text-caption font-bold">{from} &middot; text message</p>
  <div class="flex min-w-0 items-end gap-1.5">
    <svg
      class="size-3.5 shrink-0 text-card"
      viewBox="0 0 14 14"
      aria-hidden="true"
      fill="currentColor"
    >
      <path d="M14 0v14C8 14 3 12 0 8c6 0 11-3 14-8z" />
    </svg>
    <p
      class="min-w-0 rounded-[1.25rem] rounded-bl-md bg-card px-4 py-3.5 text-caption leading-relaxed [overflow-wrap:anywhere] text-card-foreground shadow-hard max-[359px]:px-3 max-[359px]:text-xs sm:text-small"
    >
      {before}{#if url}
        <a
          href={url}
          class="text-primary-ink underline underline-offset-2"
          data-sveltekit-preload-data={false}
        >
          {url}
        </a>
      {/if}{after.join('')}
    </p>
  </div>
  <p class="pl-5 text-caption">{caption}</p>
</div>
