<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import AutomationDetail from '$lib/components/broadcasts/automation-detail.svelte';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

<Seo title={data.copy.title} description="An always-on campaign." noindex />

<AutomationDetail
  backHref="/admin/restaurants/{data.restaurantId}/campaigns"
  backLabel="Campaigns"
  copy={data.copy}
  description={data.description}
  status={data.status}
  paused={data.paused}
  channels={data.channels}
  sequenceChannels={data.sequenceChannels}
  preview={data.preview}
  stats={data.stats}
  avgCheckCents={data.avgCheckCents}
  smsAudience={data.smsAudience}
  sequenceAudience={data.sequenceAudience}
  today={data.today}
  {form}
/>
