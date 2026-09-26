<script lang="ts">
  import BrandMark from './brand-mark.svelte';

  // The restaurant's mark and name at the head of a guest page. The name is the
  // page's `h1` only on a page with no heading of its own.
  let {
    name,
    logoKey,
    heading = false
  }: { name: string; logoKey: string | null; heading?: boolean } = $props();
</script>

<header class="flex flex-col items-center gap-5 text-center">
  <BrandMark {name} {logoKey} size="xl" tone="filled" framed={false} />
  <svelte:element this={heading ? 'h1' : 'p'} class="font-display text-[2.375rem] text-balance">
    {name}
  </svelte:element>
</header>
