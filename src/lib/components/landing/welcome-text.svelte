<script lang="ts">
  // The welcome text as a guest receives it: a received bubble with who sent it
  // above and what it proves below. Assembled the way `welcomeOfferSms`
  // assembles it, at real length: the caption says it fits one text, which is
  // only true at this length. The captions take the parent's ink, so the same
  // group reads on the hero's disc and on a step block.
  let { class: className = '' }: { class?: string } = $props();

  const welcomeSms =
    'Trattoria Sole VIP: Free tiramisu on your next order. Code: TIRAMISU customersfly.com/go/K3xQ8vLm Reply STOP to opt out';
</script>

<div class={['flex w-full max-w-80 flex-col gap-1.5', className]}>
  <p class="pl-3.5 text-[0.8125rem] font-bold">Trattoria Sole &middot; text message</p>
  <div class="flex items-end gap-1.5">
    <svg
      class="mb-0 size-3.5 shrink-0 text-card"
      viewBox="0 0 14 14"
      aria-hidden="true"
      fill="currentColor"
    >
      <path d="M14 0v14C8 14 3 12 0 8c6 0 11-3 14-8z" />
    </svg>
    <p
      class="rounded-[1.25rem] rounded-bl-md bg-card px-4 py-3.5 text-[0.9375rem] leading-relaxed text-card-foreground shadow-hard"
    >
      {welcomeSms}
    </p>
  </div>
  <p class="pl-5 text-[0.8125rem]">Sent at signup. Fits in one text.</p>
</div>
