<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import CheckIcon from '@lucide/svelte/icons/check';
  import CopyIcon from '@lucide/svelte/icons/copy';
  import { toast } from 'svelte-sonner';

  /**
   * Copies one link and says so for two seconds. `navigator.clipboard`
   * refuses in an unfocused or untrusted document, so the failure is said aloud.
   */
  let { value }: { value: string } = $props();

  let copied = $state(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      toast.error("Couldn't copy. Select the link and copy it by hand.");
      return;
    }
    copied = true;
    setTimeout(() => (copied = false), 2000);
    toast.success('Link copied.');
  }
</script>

<Button variant="outline" class="rounded-full" onclick={copy}>
  {#if copied}
    <CheckIcon />
    Copied
  {:else}
    <CopyIcon />
    Copy
  {/if}
</Button>
