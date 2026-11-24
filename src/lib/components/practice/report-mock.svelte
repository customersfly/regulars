<script lang="ts">
  let { class: className }: { class?: string } = $props();

  // October's four full weeks of site visits, as a share of the tallest bar's room.
  const weeks = [46, 58, 71, 88];
  const figures = [
    { label: 'Site visits', value: '412' },
    { label: 'Profile views', value: '1,280' }
  ];
  const updates = [
    { date: 'Oct 14', what: 'Friday now closes at 3 pm' },
    { date: 'Oct 2', what: 'New clinician on team page' }
  ];
</script>

<!-- One month's report for the sample practice. -->
<div
  class={['flex flex-col gap-4 rounded-2xl bg-card p-5 text-card-foreground', className]}
  role="img"
  aria-label="A sample monthly report: site visits and profile views for October, visits by week, and the two updates made that month."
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
    <div class="flex flex-1 flex-col gap-1.5">
      <!-- The latest week takes the ink, which stays apart from the blue in both modes. -->
      <div class="flex h-16 items-end justify-around border-b border-input">
        {#each weeks as height, i (i)}
          <span
            class={['w-5 rounded-t-sm', i === weeks.length - 1 ? 'bg-foreground' : 'bg-primary']}
            style:height="{height}%"
          ></span>
        {/each}
      </div>
      <p class="text-xs text-muted-foreground">Site visits by week</p>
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
