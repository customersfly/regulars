<script lang="ts">
  import PhoneText from '#lib/components/demo/phone-text.svelte';
  import { SAMPLE, SAMPLE_WELCOME_SMS } from '#lib/components/pitch/sample.js';

  /** A sample welcome text, for the hero's disc and the step it illustrates. */
  let { class: className }: { class?: string } = $props();
</script>

<PhoneText
  from={SAMPLE.name}
  body={SAMPLE_WELCOME_SMS}
  caption="Sent at signup. Fits in one text."
  class={className}
/>
