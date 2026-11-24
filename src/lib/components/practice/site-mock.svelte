<script lang="ts">
  import PhoneIcon from '@lucide/svelte/icons/phone';
  import { SAMPLE_PRACTICE } from './sample.js';

  let { class: className }: { class?: string } = $props();

  const facts = [
    { label: 'Hours', value: 'Mon to Fri, 8 to 5' },
    { label: 'Address', value: SAMPLE_PRACTICE.address },
    { label: 'Phone', value: SAMPLE_PRACTICE.phone }
  ];
</script>

<!--
  A sample practice website in a browser frame: drawn, not photographed, so it
  stays sharp at any width and follows the theme. One image to a screen reader;
  the copy beside it says what it shows.
-->
<div
  class={['overflow-hidden rounded-2xl border bg-card text-card-foreground', className]}
  role="img"
  aria-label="A sample practice website: {SAMPLE_PRACTICE.name}, with its hours, address and phone number."
>
  <div class="flex items-center gap-1.5 border-b bg-secondary px-4 py-3">
    {#each [0, 1, 2] as dot (dot)}
      <span class="size-2.5 rounded-full bg-border"></span>
    {/each}
    <span class="mx-auto h-5 w-1/2 rounded-full bg-card"></span>
  </div>

  <div class="flex flex-col gap-5 p-5 sm:p-6">
    <p class="flex items-center gap-2 text-sm font-semibold">
      <span class="size-5 rounded-md bg-primary"></span>
      {SAMPLE_PRACTICE.name}
    </p>

    <div class="grid items-center gap-5 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <div class="flex flex-col items-start gap-3">
        <p class="rounded-full bg-accent px-2.5 py-1 text-xs font-medium">Welcoming new patients</p>
        <p class="text-2xl leading-tight font-semibold tracking-tight text-balance">
          Primary care for the whole family.
        </p>
        <p
          class="flex items-center gap-1.5 rounded-full bg-foreground px-3.5 py-2 text-xs font-semibold text-background"
        >
          <PhoneIcon class="size-3" />
          Call the office
        </p>
      </div>
      <!-- Where the practice's own photograph goes. -->
      <div class="relative h-32 overflow-hidden rounded-xl bg-accent max-sm:hidden">
        <span class="absolute -bottom-10 -left-6 size-32 rounded-full bg-primary"></span>
        <span class="absolute top-4 right-5 size-10 rounded-full bg-card"></span>
      </div>
    </div>

    <!-- A row of three from `sm`; narrow, a line each. -->
    <dl class="grid gap-x-3 gap-y-1.5 border-t pt-4 text-xs sm:grid-cols-3">
      {#each facts as { label, value } (label)}
        <div class="flex justify-between gap-3 sm:flex-col sm:justify-start sm:gap-0.5">
          <dt class="text-muted-foreground">{label}</dt>
          <dd class="font-medium">{value}</dd>
        </div>
      {/each}
    </dl>
  </div>
</div>
