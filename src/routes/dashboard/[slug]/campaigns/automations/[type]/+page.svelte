<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import AutomationDetail from '$lib/components/broadcasts/automation-detail.svelte';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

<Seo title={data.copy.title} description="An always-on campaign." noindex />

<div class="mx-auto w-full max-w-5xl px-4 pt-7 pb-14 sm:pb-20">
  <AutomationDetail
    backHref="/dashboard/{data.restaurant.slug}/campaigns"
    backLabel="Campaigns"
    copy={data.copy}
    offers={data.offers}
    retired={data.retired}
    offerStats={data.offerStats}
    maxOffers={data.maxOffers}
    canAddOffer={data.canAddOffer}
    plural={data.plural}
    status={data.status}
    paused={data.paused}
    channels={data.channels}
    reminderChannels={data.reminderChannels}
    reviewChannels={data.reviewChannels}
    preview={data.preview}
    stats={data.stats}
    redemption={data.redemption}
    smsAudience={data.smsAudience}
    reminderAudience={data.reminderAudience}
    reviewAudience={data.reviewAudience}
    today={data.today}
    referral={data.referral}
    {form}
  />
</div>
