<script lang="ts">
  import Seo from '#lib/components/seo.svelte';
  import Hero from '#lib/components/practice/hero.svelte';
  import Problem from '#lib/components/practice/problem.svelte';
  import WhatYouGet from '#lib/components/practice/what-you-get.svelte';
  import HowItWorks from '#lib/components/practice/how-it-works.svelte';
  import ContactCta from '#lib/components/practice/contact-cta.svelte';
</script>

<Seo
  title="A finished website for your new medical practice"
  description="CustomersFly builds the website for a medical practice that is about to open, keeps its Google profile and listings current, and sends a report every month."
  image="social-preview-practice.png"
  imageAlt="CustomersFly: open with your website already finished."
/>

<!-- The drawings quote a sample phone number: keep iOS from making it a link that dials. -->
<svelte:head>
  <meta name="format-detection" content="telephone=no" />
</svelte:head>

<Hero />
<Problem />
<WhatYouGet />
<HowItWorks />
<ContactCta />
