<script lang="ts">
  import { countOf } from '#lib/format.js';
  // A phone-bubble mock of a text, shared by the campaigns pages and the demo.
  // `segments` is optional because the broadcast composer previews around a
  // short `<link>` placeholder, so a count taken from its string would be the
  // count of a message nobody receives.
  let {
    restaurantName,
    body,
    segments,
    live = false
  }: { restaurantName: string; body: string; segments?: number; live?: boolean } = $props();

  // A live body's link is a real anchor; a sample body's placeholder token
  // points at nothing and stays plain text.
  let parts = $derived.by(() => {
    const match = live ? body.match(/https?:\/\/\S+/) : null;
    if (!match || match.index === undefined) return { before: body, url: null, after: '' };
    return {
      before: body.slice(0, match.index),
      url: match[0],
      after: body.slice(match.index + match[0].length)
    };
  });
</script>

<div class="mx-auto w-full max-w-xs rounded-4xl border bg-muted p-3">
  <div class="mb-3 text-center">
    <div class="text-sm font-semibold">{restaurantName}</div>
    <div class="text-xs text-muted-foreground">Text message</div>
  </div>
  <!-- Incoming bubble: the guest is the receiver, not the sender. -->
  <div
    class="max-w-[92%] rounded-xl rounded-bl-sm bg-card px-3.5 py-2.5 text-sm leading-relaxed [overflow-wrap:anywhere]"
  >
    {parts.before}{#if parts.url}<a
        href={parts.url}
        class="break-all text-primary-ink underline underline-offset-2"
      >
        {parts.url}
      </a>{/if}{parts.after}
  </div>
</div>
{#if segments !== undefined}
  <p class="mt-3 text-center text-xs text-muted-foreground">
    {countOf(segments, 'segment')} &middot; {body.length} characters
  </p>
{/if}
