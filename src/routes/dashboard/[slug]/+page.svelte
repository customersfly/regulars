<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import { reveal } from '$lib/actions/reveal';
  import Results from '$lib/components/dashboard/results.svelte';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import DownloadIcon from '@lucide/svelte/icons/download';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
</script>

<Seo title="Your results" description="How your VIP club is performing." noindex />

<div class="mx-auto w-full max-w-5xl px-4 py-10 sm:py-14">
  <div use:reveal class="flex flex-col gap-2">
    <div class="flex flex-wrap items-center gap-3">
      <h1 class="font-display text-3xl font-semibold tracking-tight">{data.restaurantName}</h1>
      <Badge variant="secondary" class="rounded-full">Your results</Badge>
      {#if data.paused}
        <Badge variant="destructive" class="rounded-full">Campaign paused</Badge>
      {/if}
    </div>
    <p class="text-sm text-muted-foreground">
      {#if data.paused}
        Automated messages are paused. Your signup page is still live and still collecting VIPs.
      {:else}
        Your VIP club, from signup to return order.
      {/if}
    </p>
  </div>

  <Results stats={data.stats} />

  <div use:reveal class="mt-6">
    <Card.Root class="gap-2">
      <Card.Header>
        <Card.Title class="text-base">Signup QR code</Card.Title>
        <Card.Description>
          Guests scan this to join your VIP club. It points at your signup page and never changes,
          so a code printed today keeps working — put it on the table, the counter, the window, a
          post.
        </Card.Description>
      </Card.Header>
      <Card.Content class="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
        <!-- White backing, whatever the theme: the code is pinned dark-on-white
             and many scanners reject an inverted one. -->
        <div class="w-32 shrink-0 rounded-md bg-white p-3 [&_svg]:size-full">
          {@html data.qrSvg}
        </div>
        <div class="flex flex-col items-start gap-3">
          <p class="font-mono text-xs break-all text-muted-foreground">{data.signupUrl}</p>
          <Button href="/dashboard/{data.slug}/qr" download variant="outline" size="sm">
            <DownloadIcon />
            Download PNG
          </Button>
          <p class="text-xs text-muted-foreground">
            A large, print-ready image. Need a vector file for a sign printer? Ask us.
          </p>
        </div>
      </Card.Content>
    </Card.Root>
  </div>
</div>
