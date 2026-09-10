<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import AutomationDetail from '$lib/components/broadcasts/automation-detail.svelte';
  import { Button } from '$lib/components/ui/button';
  import CopyButton from '$lib/components/copy-button.svelte';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

<Seo title={data.copy.title} description="A partner sign's signup page." noindex />

<div class="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 pt-8 pb-14 sm:pb-20">
  <AutomationDetail
    backHref="/dashboard/{data.restaurant.slug}/campaigns"
    backLabel="Campaigns"
    copy={data.copy}
    description={data.description}
    promoCode={data.promoCode}
    orderingUrl={data.orderingUrl}
    status={data.status}
    paused={data.paused}
    channels={data.channels}
    reminderChannels={data.reminderChannels}
    reviewChannels={data.reviewChannels}
    preview={data.preview}
    stats={data.stats}
    redemption={data.redemption}
    smsAudience={data.smsAudience}
    reminderAudience={data.reminderAudience}
    reviewAudience={data.reviewAudience}
    today={data.today}
    {form}
  />

  <!-- The one thing this page has that an automation's does not: the sign
       itself. An owner reprinting a card for a partner's window needs the
       address it points at and the code that encodes it, and asking us for a
       file we already hold under their name is not a step worth keeping. -->
  <section class="rounded-2xl bg-card p-5 ring-1 ring-foreground/10">
    <h2 class="font-display text-lg font-semibold tracking-tight">The sign itself</h2>
    <p class="mt-1 text-sm text-muted-foreground">
      This is the page a guest lands on when they scan the code at {data.name}.
    </p>

    <div class="mt-4 flex flex-wrap items-center gap-3">
      <code class="min-w-0 flex-1 truncate rounded-lg bg-muted px-3 py-2 text-sm">
        {data.signupUrl}
      </code>
      <CopyButton value={data.signupUrl} label="Copy the sign's address" />
      <Button
        href="/dashboard/{data.restaurant.slug}/qr?partner={data.key}"
        variant="outline"
        class="rounded-full"
      >
        <DownloadIcon />
        QR code (PNG)
      </Button>
    </div>
  </section>
</div>
