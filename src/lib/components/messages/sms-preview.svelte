<script lang="ts">
  // A phone-bubble mock rather than an iframe: an SMS has no document to
  // sandbox, just text. The body comes straight from the same template
  // function the real send uses.
  //
  // Shared, not marketing-only: the campaigns pages show an owner what their
  // welcome and birthday texts look like with this, and the demo shows a
  // prospect the same thing. One mock, so the two cannot come to disagree
  // about what a text looks like.
  //
  // `segments` is optional because one caller must not print it. The broadcast
  // composer assembles its preview around a short `<link>` placeholder — each
  // guest's real link is their own — so a segment count taken from this string
  // would be the count of a message nobody receives, and would read "1
  // segment" over a send the carrier bills as two. That composer reports the
  // server-measured character budget under the field instead, and passes no
  // count here. Everywhere else the body is the real one and the count is
  // real with it.
  let {
    restaurantName,
    body,
    segments,
    live = false
  }: { restaurantName: string; body: string; segments?: number; live?: boolean } = $props();

  // When the body carries the visitor's own offer token, render it as a real
  // anchor — the preview doubles as a working continue button. The sample body
  // shown to someone who hasn't signed up carries a placeholder token instead,
  // which is there for length fidelity and points at nothing, so it stays plain
  // text (which is how an unopened text message looks anyway).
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
{#if segments !== undefined}
  <p class="mt-3 text-center text-xs text-muted-foreground">
    {segments} segment{segments === 1 ? '' : 's'} &middot; {body.length} characters
  </p>
{/if}
