<script lang="ts">
  import { cn } from '$lib/utils';
  import SparklesIcon from '@lucide/svelte/icons/sparkles';

  const steps = ['Sign up', 'Offer', 'Redeem', 'Dashboard'];

  let { step }: { step: 1 | 2 | 3 | 4 } = $props();
</script>

<!-- Guided-walkthrough banner shown on demo-restaurant pages only -->
<div class="border-b bg-accent/50">
  <div class="mx-auto flex w-full max-w-3xl items-center justify-between gap-4 px-4 py-2.5">
    <a
      href="/demo"
      class="flex shrink-0 items-center gap-1.5 text-sm font-semibold text-primary-ink"
    >
      <SparklesIcon class="size-4" />
      Demo
    </a>
    <ol class="flex items-center gap-1 sm:gap-1.5">
      {#each steps as label, i (label)}
        <li class="flex items-center gap-1 sm:gap-1.5">
          {#if i > 0}
            <span class="h-px w-2.5 bg-border sm:w-4" aria-hidden="true"></span>
          {/if}
          <span
            class={cn(
              'flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs',
              i + 1 === step
                ? 'bg-primary font-semibold text-primary-foreground'
                : i + 1 < step
                  ? 'font-medium text-foreground'
                  : 'text-muted-foreground'
            )}
            aria-current={i + 1 === step ? 'step' : undefined}
          >
            <span>{i + 1}</span>
            <span class={cn(i + 1 === step ? 'inline' : 'hidden sm:inline')}>{label}</span>
          </span>
        </li>
      {/each}
    </ol>
  </div>
</div>
