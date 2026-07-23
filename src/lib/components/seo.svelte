<script lang="ts">
  import { SITE_NAME, SITE_URL, TAGLINE } from '$lib/constants';

  interface Props {
    title?: string;
    description?: string;
    ogImage?: string;
  }

  let {
    title,
    description = `${TAGLINE}.`,
    ogImage = '/social-preview.png'
  }: Props = $props();

  const fullTitle = $derived(
    title ? `${title} - ${SITE_NAME}` : `${SITE_NAME} - ${TAGLINE}`
  );
</script>

<svelte:head>
  <title>{fullTitle}</title>
  <meta name="description" content={description} />
  <meta property="og:title" content={fullTitle} />
  <meta property="og:description" content={description} />
  <meta property="og:image" content="{SITE_URL}{ogImage}" />
</svelte:head>
