<script lang="ts">
  // A phone-bubble mock of a text, shared by the campaigns pages and the demo.
  // `segments` is optional because the broadcast composer previews around a
  // short `<link>` placeholder, so a count taken from its string would be the
  // count of a message nobody receives.
  import * as Bubble from '$lib/components/ui/bubble';
  import * as Message from '$lib/components/ui/message';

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

<div class="mx-auto w-full max-w-xs rounded-[2rem] border bg-muted p-3">
  <Message.Root>
    <Message.Content class="gap-3">
      <!-- The conversation's own header, so it is centred over the thread
           rather than tucked against the bubble's leading edge. -->
      <Message.Header class="flex-col items-center gap-0 self-stretch px-0 text-center">
        <span class="text-sm font-semibold text-foreground">{restaurantName}</span>
        <span>Text message</span>
      </Message.Header>
      <!-- Incoming bubble: the guest is the receiver, not the sender. -->
      <Bubble.Root variant="card" class="max-w-[92%]">
        <Bubble.Content class="rounded-2xl rounded-bl-md px-3.5 py-2.5">
          {parts.before}{#if parts.url}<a
              href={parts.url}
              class="text-primary-ink underline underline-offset-2">{parts.url}</a
            >{/if}{parts.after}
        </Bubble.Content>
      </Bubble.Root>
    </Message.Content>
  </Message.Root>
</div>
{#if segments !== undefined}
  <p class="mt-3 text-center text-xs text-muted-foreground">
    {segments} segment{segments === 1 ? '' : 's'} &middot; {body.length} characters
  </p>
{/if}
