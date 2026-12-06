<script lang="ts">
	// TEMPORARY: a gallery of the design system, until the landing page replaces it.
	import Seo from '#lib/components/seo.svelte';
	import Gallery from './gallery.svelte';
</script>

<Seo title="Design system" noindex />

<Gallery scheme="light" />
<Gallery scheme="dark" />
