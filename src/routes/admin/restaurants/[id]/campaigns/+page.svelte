<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import BackLink from '$lib/components/admin/back-link.svelte';
  import AlwaysOn from '$lib/components/broadcasts/always-on.svelte';
  import BroadcastList from '$lib/components/broadcasts/broadcast-list.svelte';
  import OfferLibrary from '$lib/components/broadcasts/offer-library.svelte';
  import * as Alert from '$lib/components/ui/alert';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();
  let message = $derived(form && 'message' in form ? form.message : null);
  let basePath = $derived(`/admin/restaurants/${data.restaurantId}/campaigns`);
</script>

<Seo title="Campaigns" description="Campaigns for this restaurant." noindex />

<div class="flex flex-col gap-10">
  <BackLink href="/admin/restaurants/{data.restaurantId}" label={data.restaurantName} />

  {#if message}
    <Alert.Root variant="destructive">
      <CircleAlertIcon />
      <Alert.Description>{message}</Alert.Description>
    </Alert.Root>
  {/if}

  <AlwaysOn
    welcome={data.welcome}
    birthday={data.birthday}
    paused={data.paused}
    {basePath}
  />
  <BroadcastList
    broadcasts={data.broadcasts}
    recipients={data.recipients}
    timezone={data.timezone}
    paused={data.paused}
    {basePath}
  />
  <OfferLibrary templates={data.templates} />
</div>
