<script lang="ts">
  import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';

  /** The way back to a restaurant from one of its sub-pages. */
  let { href, label }: { href: string; label: string } = $props();
</script>

<a
  {href}
  class="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
>
  <ArrowLeftIcon class="size-4" />
  {label}
</a>
