<script lang="ts">
  import { onDestroy } from 'svelte';
  import { Button, type ButtonSize, type ButtonVariant } from '#lib/components/ui/button/index.js';
  import CheckIcon from '@lucide/svelte/icons/check';
  import CopyIcon from '@lucide/svelte/icons/copy';
  import { toast } from 'svelte-sonner';

  /**
   * Copies one value and says so for two seconds. `navigator.clipboard`
   * refuses in an unfocused or untrusted document, so a failure is said aloud.
   */
  let {
    value,
    /** What is being copied, as the toasts name it. */
    what = 'link',
    variant = 'outline',
    size,
    class: className = 'rounded-full'
  }: {
    value: string;
    what?: string;
    variant?: ButtonVariant;
    size?: ButtonSize;
    class?: string;
  } = $props();

  let copied = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => clearTimeout(timer));

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      toast.error(`Couldn't copy. Select the ${what} and copy it by hand.`);
      return;
    }
    copied = true;
    clearTimeout(timer);
    timer = setTimeout(() => (copied = false), 2000);
    toast.success(`${what[0].toUpperCase()}${what.slice(1)} copied.`);
  }
</script>

<Button {variant} {size} class={className} onclick={copy}>
  {#if copied}
    <CheckIcon data-icon="inline-start" />
    Copied
  {:else}
    <CopyIcon data-icon="inline-start" />
    Copy<span class="sr-only"> {what}</span>
  {/if}
</Button>
