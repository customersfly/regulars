<script lang="ts">
  import type { Snippet } from 'svelte';
  import { cn } from '$lib/utils';

  // What a console list says when it has no rows to show: why, and the way back.
  let {
    title,
    class: className,
    children,
    action
  }: { title: string; class?: string; children: Snippet; action?: Snippet } = $props();
</script>

<div class={cn('rounded-3xl bg-card p-8 text-center shadow-hard', className)}>
  <h3 class="text-xl font-bold">{title}</h3>
  <p class="mx-auto mt-2 max-w-prose text-[15px] leading-relaxed text-muted-foreground">
    {@render children()}
  </p>
  {#if action}
    <div class="mt-5 flex justify-center">{@render action()}</div>
  {/if}
</div>
