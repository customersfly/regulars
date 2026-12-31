<script lang="ts">
  import { toast } from 'svelte-sonner';
  import { CopyState } from '#lib/copy-state.svelte.js';
  import { Button } from '#lib/components/ui/button/index.js';
  import CheckIcon from '@lucide/svelte/icons/check';
  import CopyIcon from '@lucide/svelte/icons/copy';

  /** Copies `value`, says so for a moment, and names what it copied to a screen reader. */
  let { value, what = 'link' }: { value: string; what?: string } = $props();

  const clip = new CopyState();

  async function copy() {
    if (!(await clip.copy(value))) {
      toast.error(`The ${what} could not be copied. Select it and copy it by hand.`);
    }
  }
</script>

<Button type="button" variant="cta-outline" size="cta-sm" onclick={copy}>
  {#if clip.copied}
    <CheckIcon data-icon="inline-start" />
  {:else}
    <CopyIcon data-icon="inline-start" />
  {/if}
  {clip.copied ? 'Copied' : 'Copy'}<span class="sr-only">{` the ${what}`}</span>
</Button>
<span class="sr-only" role="status">{clip.copied ? `The ${what} is copied.` : ''}</span>
