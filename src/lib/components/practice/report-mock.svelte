<script lang="ts">
  let { class: className }: { class?: string } = $props();

  // Fixed figures, so the drawing is the same on the server as after hydration.
  const weeks = [38, 52, 47, 64, 71, 88];
  const figures = [
    { label: 'Site visits', value: '412' },
    { label: 'Profile views', value: '1,280' }
  ];
  const updates = [
    { date: 'Oct 14', what: 'Friday hours changed to 8:00 to 3:00' },
    { date: 'Oct 2', what: 'New clinician added to the team page' }
  ];
</script>

<!-- One month's report. The figures are a sample's, and the line under the section says so. -->
<div
  class={['flex flex-col gap-4 rounded-2xl bg-card p-5 text-card-foreground', className]}
  role="img"
  aria-label="A sample monthly report: site visits and profile views for October, and the two updates made that month."
>
  <div class="flex items-baseline justify-between gap-3 text-xs">
    <p class="font-medium text-muted-foreground">Monthly report</p>
    <p class="font-semibold">October</p>
  </div>

  <div class="flex items-end gap-5">
    <div class="flex shrink-0 flex-col gap-2">
      {#each figures as { label, value } (label)}
        <p class="flex flex-col gap-1 text-xs text-muted-foreground">
          <span
            class="text-xl leading-none font-semibold tracking-tight text-card-foreground tabular-nums"
          >
            {value}
          </span>
          {label}
        </p>
      {/each}
    </div>
    <div class="flex h-20 flex-1 items-end gap-1.5">
      {#each weeks as height, i (i)}
        <span
          class={['flex-1 rounded-sm', i === weeks.length - 1 ? 'bg-primary-ink' : 'bg-primary']}
          style:height="{height}%"
        ></span>
      {/each}
    </div>
  </div>

  <div class="flex flex-col gap-2 border-t pt-3 text-xs">
    <p class="font-semibold">What we updated</p>
    {#each updates as { date, what } (date)}
      <p class="flex gap-3">
        <span class="w-11 shrink-0 text-muted-foreground tabular-nums">{date}</span>
        {what}
      </p>
    {/each}
  </div>
</div>
