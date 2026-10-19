<script lang="ts" module>
  import { STOP_NOTICE } from '#lib/sms.js';

  /**
   * A sample welcome text, in the order `welcomeOfferSms` assembles one and at
   * real length (a real-length link), since the template itself is server-only.
   * The landing page and the pitch deck both quote it.
   */
  export const sampleWelcomeSms = (restaurant: string) =>
    `${restaurant} VIP: Free tiramisu on your next order. Code: TIRAMISU customersfly.com/go/K3xQ8vLm ${STOP_NOTICE}`;
</script>

<script lang="ts">
  // The welcome text as a guest receives it: a received bubble with who sent it
  // above and what it proves below. The caption says it fits one text, which is
  // only true at this length. The captions take the parent's ink, so the same
  // group reads on the hero's disc and on a step block.
  let { class: className = '' }: { class?: string } = $props();

  const welcomeSms = sampleWelcomeSms('Trattoria Sole');
</script>

<div class={['flex w-full max-w-80 flex-col gap-1.5', className]}>
  <p class="pl-3.5 text-caption font-bold">Trattoria Sole &middot; text message</p>
  <div class="flex min-w-0 items-end gap-1.5">
    <svg
      class="mb-0 size-3.5 shrink-0 text-card"
      viewBox="0 0 14 14"
      aria-hidden="true"
      fill="currentColor"
    >
      <path d="M14 0v14C8 14 3 12 0 8c6 0 11-3 14-8z" />
    </svg>
    <p
      class="min-w-0 rounded-[1.25rem] rounded-bl-md bg-card px-4 py-3.5 text-caption leading-relaxed [overflow-wrap:anywhere] text-card-foreground shadow-hard max-[359px]:px-3 max-[359px]:text-xs sm:text-small"
    >
      {welcomeSms}
    </p>
  </div>
  <p class="pl-5 text-caption">Sent at signup. Fits in one text.</p>
</div>
