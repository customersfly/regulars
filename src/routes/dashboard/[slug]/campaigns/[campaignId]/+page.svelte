<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import BroadcastEditor from '$lib/components/broadcasts/broadcast-editor.svelte';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

<Seo title={data.broadcast.name || 'New broadcast'} description="Compose a broadcast." noindex />

<div class="px-4 py-10 sm:py-14">
  <BroadcastEditor
    broadcast={data.broadcast}
    templates={data.templates}
    recipients={data.recipients}
    previewHtml={data.previewHtml}
    timezone={data.timezone}
    basePath="/dashboard/{data.restaurant.slug}/campaigns"
    {form}
  />
</div>
