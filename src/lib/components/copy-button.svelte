<script lang="ts">
  import { Button } from '$lib/components/ui/button';
  import CheckIcon from '@lucide/svelte/icons/check';
  import CopyIcon from '@lucide/svelte/icons/copy';
  import { toast } from 'svelte-sonner';

  /**
   * Copies one short string — an address, a code — and says so for two seconds.
   *
   * The failure branch is the reason this is a component rather than an
   * `onclick`: `navigator.clipboard` refuses in an unfocused or untrusted
   * document, and a button that silently does nothing there is worse than one
   * that says "select it and copy it by hand". The partner signs surfaces both
   * print a URL somebody is about to paste into a printer's email, so both get
   * the same behaviour from one place. (The admin QR page predates this and
   * keeps its own inline copy, embedded in that page's snippet recipe.)
   */
  let {
    value,
    label = 'Copy',
    /** What was copied, named in the toast: "Address copied." */
    noun = 'address'
  }: { value: string; label?: string; noun?: string } = $props();

  let copied = $state(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      toast.error(`Couldn't copy — select the ${noun} and copy it by hand.`);
      return;
    }
    copied = true;
    setTimeout(() => (copied = false), 2000);
    toast.success(`${noun[0].toUpperCase()}${noun.slice(1)} copied.`);
  }
</script>

<Button variant="outline" class="rounded-full" onclick={copy} aria-label={label}>
  {#if copied}
    <CheckIcon />
    Copied
  {:else}
    <CopyIcon />
    Copy
  {/if}
</Button>
