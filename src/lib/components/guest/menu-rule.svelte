<script lang="ts">
  import { cn } from '$lib/utils';

  // The printed-menu divider: two hairlines around a small ornament. Purely
  // decorative, so it is presentational and the glyph is hidden from readers.
  let { class: className, glyph = '✦' }: { class?: string; glyph?: string } = $props();
</script>

<div role="presentation" class={cn('flex items-center gap-3 text-primary-ink/70', className)}>
  <span class="h-px flex-1 bg-foreground/15"></span>
  <span class="text-[10px] leading-none" aria-hidden="true">{glyph}</span>
  <span class="h-px flex-1 bg-foreground/15"></span>
</div>
