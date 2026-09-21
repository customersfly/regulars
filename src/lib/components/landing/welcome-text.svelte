<script lang="ts">
  // The welcome text as a guest receives it: a received bubble with who sent it
  // above and what it proves below. Assembled the way `welcomeOfferSms`
  // assembles it, at real length: the caption says it fits one text, which is
  // only true at this length. The captions take the parent's ink, so the same
  // group reads on the hero's disc and on a step block.
  import * as Bubble from '$lib/components/ui/bubble';
  import * as Message from '$lib/components/ui/message';

  let { class: className = '' }: { class?: string } = $props();

  const welcomeSms =
    'Trattoria Sole VIP: Free tiramisu on your next order. Code: TIRAMISU customersfly.com/go/K3xQ8vLm Reply STOP to opt out';
</script>

<Message.Root class={['w-full max-w-80', className]}>
  <Message.Content class="gap-1.5">
    <Message.Header class="pr-0 pl-3.5 text-[0.8125rem] font-bold text-current">
      Trattoria Sole &middot; text message
    </Message.Header>
    <!-- The tail is absolute inside the bubble's own relative root, the way
         `Bubble.Reactions` hangs off the edge, so it never takes a column of
         its own and the bubble keeps the full width of the group. -->
    <Bubble.Root variant="card" class="ml-5 max-w-[calc(100%-1.25rem)]">
      <Bubble.Content
        class="rounded-[1.25rem] rounded-bl-md px-4 py-3.5 text-[0.9375rem] shadow-hard"
      >
        {welcomeSms}
      </Bubble.Content>
      <svg
        class="absolute bottom-0 -left-3 size-3.5 text-card"
        viewBox="0 0 14 14"
        aria-hidden="true"
        fill="currentColor"
      >
        <path d="M14 0v14C8 14 3 12 0 8c6 0 11-3 14-8z" />
      </svg>
    </Bubble.Root>
    <Message.Footer class="pl-5 text-[0.8125rem] font-normal text-current">
      Sent at signup. Fits in one text.
    </Message.Footer>
  </Message.Content>
</Message.Root>
