<script lang="ts">
  let { children } = $props();
</script>

<!-- A guest page is the restaurant's: it gets the document and none of the
     site's header, footer, theme watcher or toasts, so it downloads none. -->
<main>{@render children()}</main>
