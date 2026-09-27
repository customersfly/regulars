<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import BroadcastEditor from '$lib/components/broadcasts/broadcast-editor.svelte';
  import BroadcastStatus from '$lib/components/broadcasts/broadcast-status.svelte';
  import * as Alert from '$lib/components/ui/alert';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let message = $derived(form && 'message' in form ? form.message : null);
  // What the last action came to, when it was not a refusal.
  let notice = $derived.by(() => {
    if (!form) return null;
    if ('started' in form) {
      return form.scheduled
        ? 'Scheduled. Nothing goes out until then, and you can still stop it.'
        : 'On its way. The first emails go out within a minute. You can close this page.';
    }
    if ('tested' in form) return `Test sent to ${form.to}. Check how it looks before sending.`;
    if ('saved' in form) return 'Saved.';
    return null;
  });
</script>

<Seo
  title={data.broadcast.name || 'New one-time campaign'}
  description="Compose a one-time campaign."
  noindex
/>

<div class="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 pt-7 pb-14 sm:px-6 sm:pb-20">
  <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
    <!-- `h2`: the layout's band is the page's `h1`. -->
    <h2 class="font-display text-3xl sm:text-4xl">
      {data.broadcast.name || 'New one-time campaign'}
    </h2>
    <BroadcastStatus broadcast={data.broadcast} pace />
  </div>

  {#if message}
    <Alert.Root variant="destructive">
      <CircleAlertIcon />
      <Alert.Description>{message}</Alert.Description>
    </Alert.Root>
  {:else if notice}
    <Alert.Root>
      <CircleCheckIcon />
      <Alert.Description>{notice}</Alert.Description>
    </Alert.Root>
  {/if}

  <!-- Keyed: another broadcast, including a new one's first save, starts a fresh form. -->
  {#key data.broadcast.id}
    <BroadcastEditor
      broadcast={data.broadcast}
      templates={data.templates}
      recipients={data.recipients}
      previewHtml={data.previewHtml}
      timezone={data.timezone}
      smsBudget={data.smsBudget}
      restaurantName={data.restaurant.name}
      redemption={data.redemption}
      libraryAction="/dashboard/{data.restaurant.slug}/campaigns?/addTemplate"
    />
  {/key}
</div>
