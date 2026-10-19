<script lang="ts">
  import { tick } from 'svelte';
  import { afterNavigate } from '$app/navigation';
  import Seo from '#lib/components/seo.svelte';
  import AlwaysOn from '#lib/components/broadcasts/always-on.svelte';
  import BroadcastList from '#lib/components/broadcasts/broadcast-list.svelte';
  import OfferLibrary from '#lib/components/broadcasts/offer-library.svelte';
  import PartnerCodes from '#lib/components/broadcasts/partner-codes.svelte';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import { addTemplate, removeTemplate } from './campaigns.remote';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
  // The last delete's refusal; a dialog's own refusal stays in its dialog.
  let message = $state<string | null>(null);
  // Another restaurant's campaigns open on this same page: its refusal is not theirs.
  afterNavigate(() => (message = null));
  let basePath = $derived(`/dashboard/${data.restaurant.slug}/campaigns`);

  // A refusal is announced where it lands: the form that asked is further down.
  let alert = $state<HTMLElement | null>(null);
  async function refused(refusal: string | null) {
    message = refusal;
    await tick();
    if (refusal) alert?.focus();
  }
</script>

<Seo
  title="Campaigns"
  description="What goes out automatically, and what you send yourself."
  noindex
/>

<div class="mx-auto flex w-full max-w-6xl flex-col gap-9 px-4 pt-7 pb-14 sm:px-6 sm:pb-20">
  {#if message}
    <Alert.Root variant="destructive" bind:ref={alert} tabindex={-1}>
      <CircleAlertIcon />
      <Alert.Description>{message}</Alert.Description>
    </Alert.Root>
  {/if}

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
  <OfferLibrary
    templates={data.templates}
    redemption={data.redemption}
    slug={data.restaurant.slug}
    add={addTemplate}
    remove={removeTemplate}
    onrefusal={refused}
  />
  <!-- Only once there is a partner code: a section about an unused feature is one to scroll past. -->
  {#if data.partners.length > 0}
    <PartnerCodes partners={data.partners} slug={data.restaurant.slug} />
  {/if}
</div>
