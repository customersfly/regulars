<script lang="ts">
  import { countOf } from '#lib/format.js';

  /**
   * A text as the guest's phone shows it: the sender line, then a received bubble. Sits on a
   * card, so the bubble takes the muted fill. `segments` is the billing count the send would see.
   */
  let {
    restaurantName,
    body,
    segments,
    class: className,
  }: { restaurantName: string; body: string; segments?: number; class?: string } = $props();
</script>

<div class={['flex max-w-sm flex-col gap-1', className]}>
  <p class="pl-3 text-xs font-bold">{restaurantName} &middot; text message</p>
  <div class="flex items-end gap-1.5">
    <svg
      class="size-3 shrink-0 text-muted"
      viewBox="0 0 14 14"
      aria-hidden="true"
      fill="currentColor"
    >
      <path d="M14 0v14C8 14 3 12 0 8c6 0 11-3 14-8z" />
    </svg>
    <p
      class="rounded-[1.25rem] rounded-bl-md bg-muted px-3.5 py-2.5 text-caption leading-relaxed [overflow-wrap:anywhere]"
    >
      {body}
    </p>
  </div>
  {#if segments !== undefined}
    <p class="pl-4.5 text-xs text-muted-foreground tabular-nums">
      <!-- Tense-free: the same line sits under a draft and under a text already sent. -->
      Counts as {countOf(segments, 'text')} per guest
    </p>
  {/if}
</div>
