<script lang="ts">
  import { tick } from 'svelte';
  import { afterNavigate } from '$app/navigation';
  import Seo from '#lib/components/seo.svelte';
  import BroadcastEditor, {
    type ComposerForm
  } from '#lib/components/broadcasts/broadcast-editor.svelte';
  import BroadcastStatus from '#lib/components/broadcasts/broadcast-status.svelte';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import { addTemplate } from '../campaigns.remote';
  import { cancel, remove, save, start, test } from './composer.remote';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  // One instance of each per campaign: Kit keeps a form's values, issues and result
  // for the visit, and another campaign or restaurant opens on this same page.
  let key = $derived(`${data.restaurant.slug}/${data.campaignId}`);
  let forms = $derived({
    save: save.for(key),
    start: start.for(key),
    cancel: cancel.for(key),
    remove: remove.for(key),
    test: test.for(key)
  });
  // The form that answered last. Another campaign opening on this page starts with none.
  let last = $state<ComposerForm | null>(null);
  afterNavigate(() => (last = null));

  let message = $derived(last && (forms[last].fields.allIssues()?.[0]?.message ?? null));
  // What the last form came to, when it was not a refusal.
  let notice = $derived.by(() => {
    const { start, cancel, test, save } = forms;
    if (last === 'start' && start.result) {
      return start.result.scheduled
        ? 'Scheduled. Nothing goes out until then, and you can still stop it.'
        : 'On its way. The first messages go out within a minute. You can close this page.';
    }
    if (last === 'cancel' && cancel.result) return 'Stopped.';
    if (last === 'test' && test.result) {
      return `Test sent to ${test.result.to}. Check how it looks before sending.`;
    }
    if (last === 'save' && save.result) return 'Saved.';
    return null;
  });
  // A start or a stop changes what the page is, so it is announced at once.
  let urgent = $derived(notice !== null && (last === 'start' || last === 'cancel'));

  // A refusal or a start is announced where it lands: the form that asked is far below it.
  let alert = $state<HTMLElement | null>(null);
  async function posted(form: ComposerForm, campaignId: string) {
    // A first save moves to the saved campaign, whose page starts with no outcome.
    if (campaignId !== data.campaignId) return;
    last = form;
    await tick();
    if (message || urgent) alert?.focus();
  }
</script>

<Seo
  title={data.broadcast.name || 'New one-time campaign'}
  description="Compose a one-time campaign."
  noindex
/>

<div class="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 pt-7 pb-14 sm:px-6 sm:pb-20">
  <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
    <!-- `h2`: the layout's band is the page's `h1`. -->
    <h2 class="min-w-0 font-display text-3xl text-balance break-words sm:text-4xl">
      <!-- A non-breaking hyphen: "one-" must not end a line. -->
      {data.broadcast.name || 'New one‑time campaign'}
    </h2>
    <BroadcastStatus broadcast={data.broadcast} ground figures={false} />
  </div>

  {#if message}
    <Alert.Root variant="destructive" bind:ref={alert} tabindex={-1}>
      <CircleAlertIcon />
      <Alert.Description>{message}</Alert.Description>
    </Alert.Root>
  {:else if notice}
    <Alert.Root role={urgent ? 'alert' : 'status'} bind:ref={alert} tabindex={-1}>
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
      slug={data.restaurant.slug}
      campaignId={data.campaignId}
      forms={{ ...forms, addOffer: addTemplate }}
      onposted={posted}
      campaignsPath="/dashboard/{data.restaurant.slug}/campaigns"
    />
  {/key}
</div>
