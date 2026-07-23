<script lang="ts">
  import { SITE_URL } from '$lib/constants';

  interface Props {
    title?: string;
    description?: string;
    ogImage?: string;
  }

  let { title, description, ogImage }: Props = $props();
</script>

<svelte:head>
  {#if title}
    <title>{title} - CustomersFly</title>
  {:else}
    <title>CustomersFly - Turning first-time guests into repeat customers</title>
  {/if}
  <meta
    name="description"
    content={description || 'Turning first-time guests into repeat customers.'}
  />
  {#if ogImage}
    <meta property="og:image" content="{SITE_URL}{ogImage}" />
  {:else}
    <meta property="og:image" content="{SITE_URL}/social-preview.png" />
  {/if}
</svelte:head>
