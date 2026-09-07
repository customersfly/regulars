<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import BroadcastEditor from '$lib/components/broadcasts/broadcast-editor.svelte';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

<Seo
  title={data.broadcast.name || 'New one-time campaign'}
  description="Compose a one-time campaign."
  noindex
/>

<div class="px-4 pt-8 pb-14 sm:pb-20">
  <BroadcastEditor
    broadcast={data.broadcast}
    templates={data.templates}
    recipients={data.recipients}
    previewHtml={data.previewHtml}
    timezone={data.timezone}
    smsBudget={data.smsBudget}
    restaurantName={data.restaurantName}
    redemption={data.redemption}
    basePath="/dashboard/{data.restaurant.slug}/campaigns"
    {form}
  />
</div>
