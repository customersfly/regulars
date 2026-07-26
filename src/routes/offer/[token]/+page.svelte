<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import DemoStepper from '$lib/components/demo/demo-stepper.svelte';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import { Separator } from '$lib/components/ui/separator';
  import * as Card from '$lib/components/ui/card';
  import GiftIcon from '@lucide/svelte/icons/gift';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();
</script>

<Seo
  title="Your {data.restaurantName} offer"
  description="Your welcome gift from {data.restaurantName}."
/>

{#if data.isDemo}
  <DemoStepper step={2} />
{/if}

<div class="flex flex-1 flex-col items-center px-4 py-10 sm:py-14">
  <div class="w-full max-w-md">
    {#if data.isDemo}
      <p class="mb-4 text-center text-sm text-muted-foreground">
        This is the hosted offer page the welcome text and email both link to.
      </p>
    {/if}

    <Card.Root class="text-center">
      <Card.Header>
        <div
          class="mx-auto mb-2 flex size-12 items-center justify-center rounded-full bg-primary/15 text-primary-ink"
        >
          <GiftIcon class="size-6" />
        </div>
        <Card.Description class="text-sm font-semibold tracking-[0.15em] uppercase">
          {data.restaurantName}
        </Card.Description>
        <Card.Title class="font-display text-2xl text-balance">
          {data.firstName}'s welcome gift
        </Card.Title>
        <Card.Description class="text-base text-foreground">{data.description}</Card.Description>
      </Card.Header>
      <Card.Content class="flex flex-col items-center gap-5">
        {#if data.status === 'active'}
          <Badge variant="secondary" class="rounded-full">Active</Badge>
        {:else if data.status === 'redeemed'}
          <Badge variant="outline" class="rounded-full">
            Redeemed{data.redeemedLabel ? ` on ${data.redeemedLabel}` : ''}
          </Badge>
        {:else}
          <Badge variant="destructive" class="rounded-full">Expired</Badge>
        {/if}

        <div
          class="mx-auto w-44 rounded-2xl border border-dashed border-primary-ink/35 bg-white p-4 [&_svg]:size-full"
          class:opacity-40={data.status !== 'active'}
        >
          <!-- Safe: SVG generated server-side by uqr from our own redeem URL, never user input -->
          {@html data.qrSvg}
        </div>

        <div>
          <p class="font-mono text-2xl font-bold tracking-[0.15em]">{data.code}</p>
          <p class="mt-1 text-sm text-muted-foreground">
            Valid until {data.expiresLabel} &middot; one-time use
          </p>
        </div>

        <Separator />

        {#if data.status === 'active'}
          {#if data.isDemo}
            <p class="text-sm text-muted-foreground">
              At the restaurant, a member of staff scans this QR code. In the demo,
              <span class="font-medium text-foreground">you play the staff role</span> — scan it with
              a second device, or continue here.
            </p>
            <Button href="/redeem?code={data.code}" size="lg" class="rounded-full">
              Redeem it as staff
              <ArrowRightIcon />
            </Button>
          {:else}
            <p class="text-sm text-muted-foreground">
              Show this page to a member of staff on your next visit — they'll scan the code and
              apply your gift.
            </p>
          {/if}
        {:else if data.status === 'redeemed'}
          <p class="text-sm text-muted-foreground">
            This offer has already been used — we hope it was delicious!
          </p>
          {#if data.isDemo}
            <Button href="/demo/dashboard" size="lg" variant="outline" class="rounded-full">
              See the owner dashboard
              <ArrowRightIcon />
            </Button>
          {/if}
        {:else}
          <p class="text-sm text-muted-foreground">
            This offer expired on {data.expiresLabel}.
          </p>
        {/if}
      </Card.Content>
    </Card.Root>

    <p class="mt-6 text-center text-xs text-muted-foreground">
      Powered by <a href="/" class="font-medium underline-offset-2 hover:underline">CustomersFly</a>
    </p>
  </div>
</div>
