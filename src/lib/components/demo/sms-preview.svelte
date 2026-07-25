<script lang="ts">
  // A phone-bubble mock rather than an iframe: an SMS has no document to
  // sandbox, just text. The body comes straight from the same template
  // function the real send uses.
  let {
    restaurantName,
    body,
    segments
  }: { restaurantName: string; body: string; segments: number } = $props();

  // The offer link in the body is the visitor's own live token, so render it as
  // a real anchor — the preview doubles as a working continue button.
  let parts = $derived.by(() => {
    const match = body.match(/https?:\/\/\S+/);
    if (!match || match.index === undefined) return { before: body, url: null, after: '' };
    return {
      before: body.slice(0, match.index),
      url: match[0],
      after: body.slice(match.index + match[0].length)
    };
  });
</script>

<div class="mx-auto w-full max-w-xs rounded-[2rem] border bg-muted p-3">
  <div class="mb-3 text-center">
    <div class="text-sm font-semibold">{restaurantName}</div>
    <div class="text-xs text-muted-foreground">Text message</div>
  </div>
  <!-- Incoming bubble: the guest is the receiver, not the sender. -->
  <div
    class="max-w-[92%] rounded-2xl rounded-bl-md bg-card px-3.5 py-2.5 text-sm leading-relaxed break-words"
  >
    {parts.before}{#if parts.url}<a
        href={parts.url}
        class="text-primary-ink underline underline-offset-2">{parts.url}</a
      >{/if}{parts.after}
  </div>
</div>
<p class="mt-3 text-center text-xs text-muted-foreground">
  {segments} segment{segments === 1 ? '' : 's'} &middot; {body.length} characters
</p>
