<!--
  static/social-preview.png is static/social-preview.svg rendered at 1200x630 with Rubik;
  render it again whenever the SVG changes.
-->
<script lang="ts">
  import { page } from '$app/state';
  import { brand } from '#lib/brand.js';

  let {
    title,
    description = brand.description,
    noindex = false,
  }: { title?: string; description?: string; noindex?: boolean } = $props();

  const fullTitle = $derived(
    title ? `${title} · ${brand.name}` : `${brand.name} · ${brand.tagline}`,
  );
  // The request's own origin and never the query string, so tracking parameters fold into
  // one URL. Concatenated, not `new URL(pathname, base)`, which reads `//host/...` as a host.
  const canonicalUrl = $derived(page.url.origin + page.url.pathname);
  // An error page is not the preferred address of anything.
  const canonical = $derived(!noindex && page.status < 400);
</script>

<svelte:head>
  <title>{fullTitle}</title>
  {#if description}
    <meta name="description" content={description} />
    <meta property="og:description" content={description} />
  {/if}
  {#if noindex}
    <meta name="robots" content="noindex, nofollow" />
  {/if}
  {#if canonical}
    <link rel="canonical" href={canonicalUrl} />
    <meta property="og:url" content={canonicalUrl} />
  {/if}
  <meta property="og:title" content={fullTitle} />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content={brand.name} />
  <meta property="og:image" content="{page.url.origin}/social-preview.png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="{brand.name}: {brand.tagline}" />
  <meta name="twitter:card" content="summary_large_image" />
</svelte:head>
