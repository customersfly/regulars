<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import Hero from '$lib/components/landing/hero.svelte';
  import Problem from '$lib/components/landing/problem.svelte';
  import HowItWorks from '$lib/components/landing/how-it-works.svelte';
  import Results from '$lib/components/landing/results.svelte';
  import DoneForYou from '$lib/components/landing/done-for-you.svelte';
  import DemoCta from '$lib/components/landing/demo-cta.svelte';
</script>

<Seo
  description="CustomersFly is the done-for-you repeat-customer system for independent restaurants. Collect guests at the table, bring them back with offers by email and text, and see the signups, link clicks and reviews it produced."
/>

<Hero />
<Problem />
<HowItWorks />
<Results />
<DoneForYou />
<DemoCta />
