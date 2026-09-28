<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import BrandMark from './brand-mark.svelte';

  // The restaurant's mark and name at the head of a guest page. The name is the
  // page's `h1` only on a page with no heading of its own. `sm` sets the name
  // small, for a page whose own heading follows close under it. The monogram is
  // the filled disc, printed in the restaurant's ink.
  let {
    name,
    logoKey,
    heading = false,
    size = 'lg',
    ...rest
  }: HTMLAttributes<HTMLElement> & {
    name: string;
    logoKey: string | null;
    heading?: boolean;
    size?: 'lg' | 'sm';
  } = $props();

  // A long name steps down rather than stacking five lines deep at 320px.
  let large = $derived(
    name.length <= 22 ? 'text-[2.375rem]' : name.length <= 40 ? 'text-[1.875rem]' : 'text-[1.5rem]'
  );
</script>

<header
  class={['flex flex-col items-center text-center', size === 'lg' ? 'gap-5' : 'gap-2.5']}
  {...rest}
>
  <BrandMark {name} {logoKey} size="xl" tone="filled" framed={false} />
  <svelte:element
    this={heading ? 'h1' : 'p'}
    class={['font-display text-balance', size === 'lg' ? large : 'text-lg -tracking-[0.02em]']}
  >
    {name}
  </svelte:element>
</header>
