<script lang="ts">
  import { toast } from 'svelte-sonner';
  import { Button } from '#lib/components/ui/button/index.js';
  import CheckIcon from '@lucide/svelte/icons/check';
  import CopyIcon from '@lucide/svelte/icons/copy';

  /** Copies `value`, says so for a moment, and names what it copied to a screen reader. */
  let { value, what = 'link' }: { value: string; what?: string } = $props();

  let copied = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      toast.error(`The ${what} could not be copied. Select it and copy it by hand.`);
      return;
    }
    copied = true;
    clearTimeout(timer);
    timer = setTimeout(() => (copied = false), 2000);
  }
</script>

<Button type="button" variant="cta-outline" size="cta-sm" onclick={copy}>
  {#if copied}
    <CheckIcon data-icon="inline-start" />
  {:else}
    <CopyIcon data-icon="inline-start" />
  {/if}
  {copied ? 'Copied' : 'Copy'}<span class="sr-only">{` the ${what}`}</span>
</Button>
<span class="sr-only" role="status">{copied ? `The ${what} is copied.` : ''}</span>
