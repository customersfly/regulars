<script lang="ts">
  // A text as the guest receives it, inside a handbook tile: the sender line,
  // then a received bubble. On `bg-muted`, not `bg-card`, because it sits on a
  // card already, and with no shadow of its own.
  let {
    restaurant,
    text,
    class: className = ''
  }: { restaurant: string; text: string; class?: string } = $props();
</script>

<div class={['flex max-w-[22rem] flex-col gap-1', className]}>
  <p class="pl-3 text-[12px] font-bold">{restaurant} &middot; text message</p>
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
      class="rounded-[1.25rem] rounded-bl-md bg-muted px-3.5 py-2.5 text-caption leading-relaxed break-words"
    >
      {text}
    </p>
  </div>
</div>
