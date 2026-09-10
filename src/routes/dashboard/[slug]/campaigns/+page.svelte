<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import AlwaysOn from '$lib/components/broadcasts/always-on.svelte';
  import BroadcastList from '$lib/components/broadcasts/broadcast-list.svelte';
  import OfferLibrary from '$lib/components/broadcasts/offer-library.svelte';
  import * as Alert from '$lib/components/ui/alert';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();
  let message = $derived(form && 'message' in form ? form.message : null);
  let basePath = $derived(`/dashboard/${data.restaurant.slug}/campaigns`);
</script>

<Seo
  title="Campaigns"
  description="What goes out automatically, and what you send yourself."
  noindex
/>

<!-- Three sections, spaced like sections rather than stacked like cards: an
     owner reads down this page looking for one of the three, and a uniform
     six-unit gap made them one undifferentiated column of boxes. -->
<div class="mx-auto flex w-full max-w-5xl flex-col gap-10 px-4 pt-8 pb-14 sm:pb-20">
  {#if message}
    <Alert.Root variant="destructive">
      <CircleAlertIcon />
      <Alert.Description>{message}</Alert.Description>
    </Alert.Root>
  {/if}

  <AlwaysOn
    welcome={data.welcome}
    birthday={data.birthday}
    partners={data.partners}
    paused={data.paused}
    redemption={data.redemption}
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
