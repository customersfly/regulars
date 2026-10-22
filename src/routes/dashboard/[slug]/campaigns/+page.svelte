<script lang="ts">
  import Seo from '#lib/components/seo.svelte';
  import AlwaysOn from '#lib/components/broadcasts/always-on.svelte';
  import BroadcastList from '#lib/components/broadcasts/broadcast-list.svelte';
  import OfferLibrary from '#lib/components/broadcasts/offer-library.svelte';
  import PartnerCodes from '#lib/components/broadcasts/partner-codes.svelte';
  import { addTemplate, removeTemplate } from './campaigns.remote';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
  let basePath = $derived(`/dashboard/${data.restaurant.slug}/campaigns`);
  // Keyed to the restaurant: the switcher reuses this page for another one.
  let library = $derived({ add: addTemplate.for(data.restaurant.id), remove: removeTemplate });
</script>

<Seo
  title="Campaigns"
  description="What goes out automatically, and what you send yourself."
  noindex
/>

<div class="mx-auto flex w-full max-w-6xl flex-col gap-9 px-4 pt-7 pb-14 sm:px-6 sm:pb-20">
  <!-- The screen's own action first: what you send yourself, then what runs by
       itself, then the offers both draw on, then the read-only partner codes. -->
  <BroadcastList
    broadcasts={data.broadcasts}
    recipients={data.recipients}
    timezone={data.timezone}
    paused={data.restaurant.paused}
    {basePath}
  />
  <AlwaysOn
    automations={data.automations}
    paused={data.restaurant.paused}
    redemption={data.redemption}
    {basePath}
  />
  <OfferLibrary templates={data.templates} redemption={data.redemption} forms={library} />
  <!-- Only once there is a partner code: a section about an unused feature is one to scroll past. -->
  {#if data.partners.length > 0}
    <PartnerCodes partners={data.partners} slug={data.restaurant.slug} />
  {/if}
</div>
