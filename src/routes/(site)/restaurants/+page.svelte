<script lang="ts">
  import Seo from '#lib/components/seo.svelte';
  import Hero from '#lib/components/landing/hero.svelte';
  import HowItWorks from '#lib/components/landing/how-it-works.svelte';
  import Results from '#lib/components/landing/results.svelte';
  import DoneForYou from '#lib/components/landing/done-for-you.svelte';
  import ContactCta from '#lib/components/landing/contact-cta.svelte';
</script>

<Seo
  description="CustomersFly is the done-for-you repeat-customer system for independent restaurants. Collect guests at the table, bring them back with offers by email and text, and see the signups, link clicks and reviews it produced."
/>

<Hero />
<HowItWorks />
<Results />
<DoneForYou />
<ContactCta />
