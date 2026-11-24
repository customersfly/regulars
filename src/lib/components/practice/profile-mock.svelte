<script lang="ts">
  import CheckIcon from '@lucide/svelte/icons/check';
  import ClockIcon from '@lucide/svelte/icons/clock';
  import MapPinIcon from '@lucide/svelte/icons/map-pin';
  import PhoneIcon from '@lucide/svelte/icons/phone';
  import { SAMPLE_PRACTICE } from './sample.js';

  let { class: className }: { class?: string } = $props();

  const rows = [
    { icon: ClockIcon, text: 'Open, closes 5 PM' },
    { icon: MapPinIcon, text: SAMPLE_PRACTICE.address },
    { icon: PhoneIcon, text: SAMPLE_PRACTICE.phone }
  ];
</script>

<!-- The same practice as its Google profile shows it, with the facts the site carries. -->
<div
  class={['flex flex-col gap-3 rounded-2xl border bg-card p-4 text-card-foreground', className]}
  role="img"
  aria-label="The sample practice’s Google profile, showing the same hours, address and phone number as its website."
>
  <div class="flex items-center justify-between gap-3">
    <p class="text-xs font-medium text-muted-foreground">Google profile</p>
    <p
      class="flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-accent-foreground"
    >
      <CheckIcon class="size-3" />
      Current
    </p>
  </div>
  <div>
    <p class="text-sm leading-snug font-semibold">{SAMPLE_PRACTICE.name}</p>
    <p class="text-xs text-muted-foreground">{SAMPLE_PRACTICE.kind}</p>
  </div>
  <ul class="flex flex-col gap-1.5 border-t pt-3">
    {#each rows as { icon: Icon, text } (text)}
      <li class="flex items-center gap-2 text-xs">
        <Icon class="size-3.5 shrink-0 text-primary-ink" />
        {text}
      </li>
    {/each}
  </ul>
</div>
