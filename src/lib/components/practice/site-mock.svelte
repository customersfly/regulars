<script lang="ts">
  import { SAMPLE_PRACTICE as practice } from './sample.js';

  let { class: className }: { class?: string } = $props();
</script>

<!--
  The sample practice's website in a browser frame. One image to a screen
  reader; the copy beside it says what it shows.
-->
<div
  class={['@container overflow-hidden rounded-2xl bg-card text-card-foreground', className]}
  role="img"
  aria-label="A sample practice website: {practice.name}, with its opening hours, address and phone number."
>
  <div class="flex items-center gap-1.5 bg-secondary px-4 py-3">
    {#each [0, 1, 2] as dot (dot)}
      <span class="size-2.5 rounded-full bg-input"></span>
    {/each}
    <p class="mx-auto rounded-full bg-card px-4 py-1 text-xs text-muted-foreground">
      {practice.site}
    </p>
  </div>

  <div class="flex items-center justify-between gap-4 border-b px-6 py-4 text-xs">
    <p class="flex items-center gap-2 text-sm font-semibold">
      <span
        class="grid size-6 place-items-center rounded-md bg-primary text-xs text-primary-foreground"
      >
        A
      </span>
      {practice.name}
    </p>
    <p class="flex items-center gap-5 font-medium text-muted-foreground">
      <span>Care</span>
      <span>Team</span>
      <span>Visit</span>
    </p>
  </div>

  <!-- The right padding is the phone view's footprint: the hero stands it on
       that corner. A wide browser has room between the two for what the
       practice treats; a narrow one shows the first column alone. -->
  <div class="flex gap-12 p-6 pr-44">
    <div class="flex w-full max-w-[23rem] flex-col items-start gap-4">
      <p class="text-[1.625rem] leading-[1.15] font-semibold tracking-tight text-balance">
        {practice.headline}
      </p>
      <p class="text-xs leading-relaxed text-muted-foreground">
        Checkups, sick visits and long-term care for adults and children. New patients welcome.
      </p>
      <p class="rounded-full bg-foreground px-3.5 py-2 text-xs font-semibold text-background">
        Call {practice.phone}
      </p>
      <dl class="mt-1 flex w-full flex-col gap-1.5 border-t pt-4 text-xs">
        {#each practice.hours as { days, open } (days)}
          <div class="flex justify-between gap-3">
            <dt class="text-muted-foreground">{days}</dt>
            <dd class="font-medium tabular-nums">{open}</dd>
          </div>
        {/each}
      </dl>
      <p class="text-xs text-muted-foreground">{practice.address}</p>
    </div>

    <div class="flex flex-1 flex-col gap-3 text-xs @max-[46rem]:hidden">
      <p class="text-sm font-semibold">Care</p>
      <ul class="flex flex-col gap-2 text-muted-foreground">
        {#each practice.care as service (service)}
          <li class="border-t pt-2">{service}</li>
        {/each}
      </ul>
    </div>
  </div>
</div>
