<!--
  static/social-preview.png is static/social-preview.svg rasterized at 1200x630, the size
  declared in the og:image tags below; re-render it whenever the SVG changes.
-->
<script lang="ts">
  import { page } from '$app/state';
  import { SITE_NAME, SITE_URL, TAGLINE } from '#lib/constants.js';

  interface Props {
    title?: string;
    description?: string;
    noindex?: boolean;
  }

  let { title, description = `${TAGLINE}.`, noindex = false }: Props = $props();

  const fullTitle = $derived(title ? `${title} - ${SITE_NAME}` : `${SITE_NAME} - ${TAGLINE}`);
  // Always the production origin and never the query string, so preview hosts and
  // tracking parameters fold into one URL. Concatenated, not `new URL(pathname, base)`,
  // which reads a `//host/...` pathname as protocol-relative and leaves the site.
  const canonicalUrl = $derived(SITE_URL + page.url.pathname);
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
  <meta property="og:site_name" content={SITE_NAME} />
  <meta property="og:image" content="{SITE_URL}/social-preview.png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="{SITE_NAME}: turn first-time guests into regulars." />
  <meta name="twitter:card" content="summary_large_image" />
</svelte:head>
