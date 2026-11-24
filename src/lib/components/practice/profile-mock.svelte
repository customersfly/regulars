<script lang="ts">
  import CheckIcon from '@lucide/svelte/icons/check';
  import ClockIcon from '@lucide/svelte/icons/clock';
  import MapPinIcon from '@lucide/svelte/icons/map-pin';
  import PhoneIcon from '@lucide/svelte/icons/phone';
  import { SAMPLE_PRACTICE as practice } from './sample.js';

  let { class: className }: { class?: string } = $props();

  const rows = [
    { icon: ClockIcon, text: 'Open, closes 5 pm' },
    { icon: MapPinIcon, text: practice.address },
    { icon: PhoneIcon, text: practice.phone }
  ];
</script>

<!-- The same practice as its Google profile shows it, with the facts the site carries. -->
<div
  class={['flex flex-col gap-3 rounded-2xl bg-card p-5 text-card-foreground', className]}
  role="img"
  aria-label="The sample practice’s Google profile, showing the same hours, address and phone number as its website."
>
  <p class="text-xs font-medium text-muted-foreground">Google profile</p>
  <div>
    <p class="leading-snug font-semibold">{practice.name}</p>
    <p class="text-xs text-muted-foreground">{practice.kind}</p>
  </div>
  <ul class="flex flex-col gap-2 border-t pt-3 text-xs">
    {#each rows as { icon: Icon, text } (text)}
      <li class="flex items-center gap-2">
        <Icon class="size-3.5 shrink-0 text-muted-foreground" />
        {text}
      </li>
    {/each}
  </ul>
  <p class="flex items-center gap-2 border-t pt-3 text-xs font-semibold text-primary-ink">
    <CheckIcon class="size-3.5 shrink-0" />
    Matches the website
  </p>
</div>
