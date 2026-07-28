<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import BackLink from '$lib/components/admin/back-link.svelte';
  import BroadcastList from '$lib/components/broadcasts/broadcast-list.svelte';
  import OfferLibrary from '$lib/components/broadcasts/offer-library.svelte';
  import * as Alert from '$lib/components/ui/alert';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();
  let message = $derived(form && 'message' in form ? form.message : null);
  let basePath = $derived(`/admin/restaurants/${data.restaurantId}/broadcasts`);
</script>

<Seo title="Broadcasts" description="Broadcasts for this restaurant." noindex />

<div class="flex flex-col gap-6">
  <BackLink href="/admin/restaurants/{data.restaurantId}" label={data.restaurantName} />

  {#if message}
    <Alert.Root variant="destructive">
      <CircleAlertIcon />
      <Alert.Description>{message}</Alert.Description>
    </Alert.Root>
  {/if}

  <BroadcastList broadcasts={data.broadcasts} recipients={data.recipients} {basePath} />
  <OfferLibrary templates={data.templates} />
</div>
