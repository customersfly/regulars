<script lang="ts">
  import { USE_WORDING } from '#lib/redemption.js';
  import Seo from '#lib/components/seo.svelte';
  import AutomationCards from '#lib/components/campaigns/automation-cards.svelte';
  import BroadcastList from '#lib/components/campaigns/broadcast-list.svelte';
  import GiftSet from '#lib/components/campaigns/gift-set.svelte';
  import { LIBRARY } from '#lib/components/campaigns/library.js';
  import * as Card from '#lib/components/ui/card/index.js';
  import { getCampaigns } from './campaigns.remote';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  let r = $derived(data.restaurant);
  let campaigns = $derived(getCampaigns(r.slug));
  // A refresh that fails keeps the last figures; only a first load that fails is the error page.
  const view = $derived(await campaigns.catch((e) => campaigns.current ?? Promise.reject(e)));
  let basePath = $derived(`/dashboard/${r.slug}/campaigns`);

  // A campaign sending now moves on its own; its countdown follows without a reload.
  let sending = $derived(view.broadcasts.some((b) => b.status === 'sending'));
  $effect(() => {
    if (!sending) return;
    const timer = setInterval(() => campaigns.refresh(), 4_000);
    return () => clearInterval(timer);
  });
</script>

<Seo title="Campaigns" description="What goes out by itself, and what you send yourself." noindex />

<div class="flex flex-col gap-9">
  <BroadcastList
    broadcasts={view.broadcasts}
    {basePath}
    audience={view.audience}
    sendable={view.sendable}
    timezone={view.timezone}
    paused={r.paused}
    redemption={view.redemption}
  />

  <AutomationCards
    automations={view.automations}
    {basePath}
    paused={r.paused}
    redemption={view.redemption}
  />

  <section class="flex flex-col gap-4" aria-labelledby="library">
    <div>
      <h2 id="library" class="font-display text-3xl">Gift library</h2>
      <p class="mt-2 max-w-[62ch] text-small leading-relaxed text-pretty text-muted-foreground">
        Gifts a one-off campaign can carry. The always-on campaigns keep their own, on their pages.
      </p>
    </div>
    <Card.Root class="p-6 max-sm:px-4">
      <GiftSet
        gifts={view.library}
        set={LIBRARY}
        slug={r.slug}
        limit={null}
        redemption={view.redemption}
        named
        label="gift"
        placeholder="A second pizza, half price"
        usedWord={USE_WORDING[view.redemption].counted}
      />
    </Card.Root>
  </section>
</div>
