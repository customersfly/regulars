<script lang="ts">
  import { untrack } from 'svelte';
  import { Button } from '#lib/components/ui/button/index.js';

  /**
   * In place of a campaign preview that failed. Changed copy loads it again by itself; the copy
   * of a campaign that has started cannot change, so there it has a button.
   */
  let { copy, editable, retry }: { copy: object; editable: boolean; retry: () => void } = $props();

  // Compared as text: a caller may build the object afresh on every read.
  let current = $derived(JSON.stringify(copy));
  const refused = untrack(() => current);
  $effect(() => {
    if (current === refused) return;
    // A task later: a boundary reset while this change is still landing renders the old copy.
    const timer = setTimeout(retry);
    return () => clearTimeout(timer);
  });
</script>

<div class="flex flex-col items-start gap-3">
  <p class="text-caption text-muted-foreground">
    The preview could not be rendered just now.
    {#if editable}It comes back as you keep typing.{/if}
  </p>
  {#if !editable}
    <Button variant="cta-outline" size="cta-sm" onclick={retry}>Load the preview again</Button>
  {/if}
</div>
