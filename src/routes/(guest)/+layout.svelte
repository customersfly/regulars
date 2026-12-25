<script lang="ts">
  import type { LayoutProps } from './$types';

  let { children }: LayoutProps = $props();
</script>

<!-- A guest page is the restaurant's: no header, footer, theme watcher or toasts, so it
     downloads none of them. -->
<main>{@render children()}</main>
