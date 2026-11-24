<script lang="ts">
  import { SAMPLE_PRACTICE as practice } from './sample.js';

  let { class: className }: { class?: string } = $props();
</script>

<!-- The frame is the ink, so it stays visible in the dark. -->
<div
  class={['rounded-[2rem] bg-foreground p-1.5', className]}
  role="img"
  aria-label="The sample practice website on a phone, with the same opening hours, address and phone number."
>
  <div class="flex flex-col gap-4 rounded-[1.625rem] bg-card p-4 py-5 text-card-foreground">
    <p class="flex items-center gap-2 text-xs font-semibold">
      <span
        class="grid size-5 shrink-0 place-items-center rounded-md bg-primary text-[0.6875rem] text-primary-foreground"
      >
        A
      </span>
      {practice.name}
    </p>
    <p class="text-xl leading-[1.15] font-semibold tracking-tight text-balance">
      {practice.headline}
    </p>
    <p
      class="rounded-full bg-foreground px-3 py-2 text-center text-xs font-semibold text-background"
    >
      Call {practice.phone}
    </p>
    <dl class="flex flex-col gap-1.5 border-t pt-4 text-xs">
      {#each practice.hours as { days, open } (days)}
        <div class="flex justify-between gap-2">
          <dt class="text-muted-foreground">{days}</dt>
          <dd class="font-medium tabular-nums">{open}</dd>
        </div>
      {/each}
    </dl>
    <p class="text-xs text-muted-foreground">{practice.address}</p>
  </div>
</div>
