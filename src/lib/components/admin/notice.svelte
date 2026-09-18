<script lang="ts" module>
  // What the console says back after an action. `plain` reports success on a
  // card; `alert` is the one an admin still has to do something about.
  export type NoticeTone = 'plain' | 'alert';
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import { cn } from '$lib/utils';

  let {
    tone = 'plain',
    title,
    class: className,
    children
  }: {
    tone?: NoticeTone;
    /** Omitted where the body is a single sentence that needs no heading. */
    title?: string;
    class?: string;
    children: Snippet;
  } = $props();
</script>

<div
  class={cn(
    'flex items-start gap-3 rounded-xl p-4',
    tone === 'alert' ? 'bg-destructive/10' : 'bg-card shadow-hard',
    className
  )}
  role={tone === 'alert' ? 'alert' : 'status'}
>
  {#if tone === 'alert'}
    <CircleAlertIcon class="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
  {:else}
    <CircleCheckIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
  {/if}
  <div class="min-w-0 flex-1">
    {#if title}
      <p class={cn('text-sm font-bold', tone === 'alert' && 'text-destructive')}>{title}</p>
    {/if}
    <p
      class={cn(
        'text-[13px] leading-relaxed',
        title ? 'mt-1 text-muted-foreground' : tone === 'alert' ? 'text-destructive' : ''
      )}
    >
      {@render children()}
    </p>
  </div>
</div>
