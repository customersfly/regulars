<script lang="ts">
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import { Badge } from '$lib/components/ui/badge';
  import type { SetupState } from '$lib/server/setup-state';

  /**
   * What a restaurant still needs, rendered the same way in the list and on
   * the detail page so the two can never disagree about "ready".
   *
   * `compact` is a table cell: labels only. `full` adds the consequence under
   * each, which is the whole point of the detail page — a gap nobody can act
   * on is just a dot.
   *
   * Deliberately muted rather than destructive. Every restaurant created five
   * minutes ago has gaps by construction, so red would be permanent on new
   * rows and teach the eye to skip the column — the same reasoning the
   * scheduled-jobs card records for its deliberately-not-red "Never run".
   */
  let { state, variant = 'compact' }: { state: SetupState; variant?: 'compact' | 'full' } =
    $props();
</script>

{#if state.kind === 'demo'}
  <span class="text-sm text-muted-foreground">Not applicable</span>
{:else if state.kind === 'ready'}
  <Badge variant="secondary" class="rounded-full">Ready</Badge>
{:else}
  <ul class="flex flex-col {variant === 'full' ? 'gap-3' : 'gap-0.5'}">
    {#each state.gaps as gap (gap.key)}
      <li class="text-sm">
        <span class="flex items-center gap-1.5 text-muted-foreground">
          <CircleAlertIcon class="size-3.5 shrink-0" />
          {gap.label}
        </span>
        {#if variant === 'full'}
          <p class="mt-0.5 ml-5 text-xs text-muted-foreground">{gap.consequence}</p>
        {/if}
      </li>
    {/each}
  </ul>
{/if}
