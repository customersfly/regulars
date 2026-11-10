<script lang="ts">
  import { tick } from 'svelte';
  import { formIssue } from '#lib/remote-forms.js';
  import Seo from '#lib/components/seo.svelte';
  import BroadcastEditor from '#lib/components/broadcasts/broadcast-editor.svelte';
  import BroadcastStatus from '#lib/components/broadcasts/broadcast-status.svelte';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import { addTemplate } from '../campaigns.remote';
  import { cancel, remove, save, start, test } from './campaign.remote';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  // Keyed to the campaign: Kit keeps a form's result for the visit, and this
  // page is reused from one campaign to the next (and for the new one).
  let key = $derived(`${data.restaurant.id}/${data.broadcast.id}`);
  let forms = $derived({
    save: save.for(key),
    start: start.for(key),
    cancel: cancel.for(key),
    remove: remove.for(key),
    test: test.for(key)
  });
  let library = $derived(addTemplate.for(data.restaurant.id));

  // The form that answered last is the one the alert speaks for; a writable
  // derived, so a new campaign starts with none. Without script there is no
  // "last": the page comes back with one form's answer.
  let last = $derived.by((): keyof typeof forms | null => (void key, null));
  let answered = $derived(
    last
      ? forms[last]
      : Object.values(forms).find((f) => f.result !== undefined || formIssue(f) !== null)
  );
  let message = $derived(answered ? formIssue(answered) : null);
  let result = $derived(answered?.result);
  // What the last form came to, when it was not a refusal.
  let notice = $derived.by(() => {
    if (!result) return null;
    if ('started' in result) {
      return result.scheduled
        ? 'Scheduled. Nothing goes out until then, and you can still stop it.'
        : 'On its way. The first messages go out within a minute. You can close this page.';
    }
    if ('cancelled' in result) return 'Stopped.';
    if ('tested' in result) return `Test sent to ${result.to}. Check how it looks before sending.`;
    return 'Saved.';
  });
  let urgent = $derived(!!result && ('started' in result || 'cancelled' in result));

  // A refusal or a start is announced where it lands: the form that asked is far below it.
  let alert = $state<HTMLElement | null>(null);
  $effect(() => {
    // Read the answer itself: a refusal repeated word for word is still news.
    void answered?.fields.allIssues();
    if (message || urgent) tick().then(() => alert?.focus());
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
      {forms}
      {library}
      onanswer={(form) => (last = form)}
      campaignsPath="/dashboard/{data.restaurant.slug}/campaigns"
    />
  {/key}
</div>
