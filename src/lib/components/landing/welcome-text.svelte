<script lang="ts">
  /**
   * A sample welcome text as a guest receives it: who sent it above, what it proves below.
   * Written out at real length in the order the welcome template assembles one, since the
   * template is server-only. The captions take the parent's ink, so the group reads on the
   * hero's disc and on a step block alike.
   */
  let { class: className = '' }: { class?: string } = $props();

  const SAMPLE =
    'Trattoria Sole VIP: Free tiramisu on your next order. Code: TIRAMISU https://example.com/go/K3xQ8vLm Reply STOP to opt out';
</script>

<div class={['flex w-full max-w-80 flex-col gap-1.5', className]}>
  <p class="pl-3.5 text-caption font-bold">Trattoria Sole &middot; text message</p>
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
      {SAMPLE}
    </p>
  </div>
  <p class="pl-5 text-caption">Sent at signup. Fits in one text.</p>
</div>
