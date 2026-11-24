<script lang="ts">
  let { class: className }: { class?: string } = $props();

  // Fixed heights, so the drawing is the same on the server as after hydration.
  const weeks = [38, 52, 47, 64, 71, 88];
</script>

<!-- One month's report as a tile. The figures are a sample's, and the caption under the section says so. -->
<div
  class={['flex flex-col gap-3 rounded-2xl border bg-card p-4 text-card-foreground', className]}
  role="img"
  aria-label="A sample monthly report: site visits rising over six weeks."
>
  <div class="flex items-baseline justify-between gap-3">
    <p class="text-xs font-medium text-muted-foreground">Monthly report</p>
    <p class="text-xs font-semibold">October</p>
  </div>
  <div class="flex h-16 items-end gap-1.5">
    {#each weeks as height, i (i)}
      <span
        class={['flex-1 rounded-sm', i === weeks.length - 1 ? 'bg-primary-ink' : 'bg-primary']}
        style:height="{height}%"
      ></span>
    {/each}
  </div>
  <div class="flex items-baseline justify-between gap-3 border-t pt-3">
    <p class="text-xs text-muted-foreground">Site visits</p>
    <p class="text-sm font-semibold tabular-nums">412</p>
  </div>
</div>
