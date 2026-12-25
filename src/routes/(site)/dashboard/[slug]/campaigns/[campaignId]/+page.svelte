<script lang="ts">
  import Seo from '#lib/components/seo.svelte';
  import CampaignPreview from '#lib/components/campaigns/campaign-preview.svelte';
  import CampaignRecord from '#lib/components/campaigns/campaign-record.svelte';
  import CampaignStatus from '#lib/components/campaigns/campaign-status.svelte';
  import Composer from '#lib/components/campaigns/composer.svelte';
  import PreviewFailed from '#lib/components/campaigns/preview-failed.svelte';
  import * as Alert from '#lib/components/ui/alert/index.js';
  import { Spinner } from '#lib/components/ui/spinner/index.js';
  import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
  import CirclePauseIcon from '@lucide/svelte/icons/circle-pause';
  import type { Channels } from '#lib/server/db/schema.js';
  import {
    cancelCampaign,
    deleteCampaign,
    getComposer,
    previewCampaign,
    saveCampaign,
    scheduleCampaign,
    sendCampaign,
    sendTest,
  } from './campaign.remote';
  import type { PageProps } from './$types';

  let { data, params }: PageProps = $props();

  let r = $derived(data.restaurant);
  let id = $derived(params.campaignId);
  let composer = $derived(getComposer({ slug: data.restaurant.slug, id: params.campaignId }));
  // A refresh that fails keeps the last figures; only a first load that fails is the error page.
  const view = $derived(await composer.catch((e) => composer.current ?? Promise.reject(e)));
  let campaign = $derived(view.campaign);
  let editable = $derived(
    !campaign || campaign.status === 'draft' || campaign.status === 'scheduled',
  );

  // Keyed to the campaign: Kit keeps a form's answer for the visit, and this page is reused.
  let forms = $derived({
    save: saveCampaign.for(id),
    send: sendCampaign.for(id),
    schedule: scheduleCampaign.for(id),
    cancel: cancelCampaign.for(id),
    remove: deleteCampaign.for(id),
    test: sendTest.for(id),
  });

  // While it sends, its figures follow without a reload.
  let sending = $derived(campaign?.status === 'sending');
  $effect(() => {
    if (!sending) return;
    const timer = setInterval(() => composer.refresh(), 3_000);
    return () => clearInterval(timer);
  });
</script>

<Seo title={campaign?.name || 'New campaign'} description="A one-off campaign." noindex />

{#snippet previewOf(copy: {
  channels: Channels;
  subject: string;
  body: string;
  smsBody: string;
  templateId: string;
})}
  <svelte:boundary>
    <CampaignPreview preview={previewCampaign({ slug: r.slug, ...copy })} restaurantName={r.name} />
    {#snippet pending()}
      <p class="flex items-center gap-2 text-caption text-muted-foreground">
        <Spinner /> Rendering the preview…
      </p>
    {/snippet}
    {#snippet failed(_error, reset)}
      <PreviewFailed
        {copy}
        {editable}
        retry={() => {
          // Kit may still hold this copy's failed answer, which a reset alone would show again.
          void previewCampaign({ slug: r.slug, ...copy }).refresh();
          reset();
        }}
      />
    {/snippet}
  </svelte:boundary>
{/snippet}

<div class="flex flex-col gap-5">
  <a
    href="/dashboard/{r.slug}/campaigns"
    class="flex w-fit items-center gap-1.5 text-caption font-medium text-muted-foreground hover:text-foreground"
  >
    <ArrowLeftIcon class="size-4" aria-hidden="true" />
    All campaigns
  </a>

  <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
    <!-- `h2`: the layout's band is the page's `h1`. -->
    <h2 class="min-w-0 font-display text-3xl text-balance break-words sm:text-4xl">
      {campaign?.name || 'New campaign'}
    </h2>
    {#if campaign}<CampaignStatus status={campaign.status} paused={r.paused} ground />{/if}
  </div>

  {#if r.paused && editable}
    <Alert.Root role="status">
      <CirclePauseIcon />
      <Alert.Title>Your restaurant is paused</Alert.Title>
      <Alert.Description>
        You can write and save, but nothing can be sent or start on schedule until the pause is
        lifted.
      </Alert.Description>
    </Alert.Root>
  {/if}

  <!-- Keyed to the loaded campaign, not the URL: the params change before its data arrives. -->
  {#key campaign?.id}
    {#if campaign && !editable}
      <CampaignRecord
        slug={r.slug}
        {campaign}
        timezone={view.timezone}
        redemption={view.redemption}
        paused={r.paused}
        cancel={forms.cancel}
      >
        {#snippet preview()}
          {@render previewOf({
            channels: campaign.channels,
            subject: campaign.subject,
            body: campaign.body,
            smsBody: campaign.smsBody,
            templateId: campaign.templateId ?? '',
          })}
        {/snippet}
      </CampaignRecord>
    {:else}
      <Composer
        slug={r.slug}
        draft={campaign}
        library={view.library}
        audience={view.audience}
        open={view.open}
        smsBudget={view.smsBudget}
        restaurantName={view.restaurantName}
        timezone={view.timezone}
        {forms}
        preview={previewOf}
      />
    {/if}
  {/key}
</div>
