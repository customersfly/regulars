<script lang="ts">
  import Seo from '$lib/components/seo.svelte';
  import SmsPreview from '$lib/components/messages/sms-preview.svelte';
  import { reveal } from '$lib/actions/reveal';
  import { Badge } from '$lib/components/ui/badge';
  import { Button } from '$lib/components/ui/button';
  import * as Card from '$lib/components/ui/card';
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
  import ClockIcon from '@lucide/svelte/icons/clock';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  let previews = $derived([
    {
      timing: 'Day 4 after signup',
      condition: 'Sent only if the welcome offer is still unredeemed',
      subject: data.reminder.subject,
      html: data.reminder.html
    },
    {
      timing: 'The moment the offer is redeemed',
      condition: 'Asks for a Google review while the visit is still fresh',
      subject: data.review.subject,
      html: data.review.html
    }
  ]);
</script>

<Seo
  title="Automated messages"
  description="Preview the welcome text and the follow-up emails CustomersFly sends automatically."
/>

<div class="mx-auto w-full max-w-3xl px-4 py-12 sm:py-16">
  <div use:reveal class="flex flex-col items-center gap-4 text-center">
    <Badge variant="secondary" class="rounded-full px-3.5 py-1.5 text-[0.8rem] font-medium">
      Preview &middot; these send themselves
    </Badge>
    <h1
      class="font-display text-[clamp(2rem,5vw,3rem)] leading-[1.05] font-semibold tracking-tight text-balance"
    >
      The messages you never have to remember.
    </h1>
    <p class="max-w-xl text-base leading-relaxed text-pretty text-muted-foreground">
      A text lands the moment your guest signs up, and CustomersFly keeps working on its own from
      there. The demo doesn't make you wait four days — here's exactly what {data.firstName ===
      'Sofia'
        ? 'a guest'
        : data.firstName} would receive, rendered by the same templates that send the real thing.
    </p>
  </div>

  <div class="mt-12 flex flex-col gap-8">
    <div use:reveal>
      <Card.Root>
        <Card.Header>
          <div class="flex items-center gap-2 text-sm font-semibold text-primary-ink">
            <ClockIcon class="size-4" />
            Immediately after signup
          </div>
          <Card.Title class="text-lg">Your welcome offer, by text</Card.Title>
          <Card.Description>
            Sent alongside the welcome email, the moment the guest signs up
          </Card.Description>
        </Card.Header>
        <Card.Content>
          <SmsPreview
            restaurantName={data.restaurantName}
            body={data.welcomeSms.body}
            segments={data.welcomeSms.segments}
            live={data.welcomeSms.live}
          />
        </Card.Content>
      </Card.Root>
    </div>

    {#each previews as preview, i (preview.timing)}
      <div use:reveal={(i + 1) * 80}>
        <Card.Root>
          <Card.Header>
            <div class="flex items-center gap-2 text-sm font-semibold text-primary-ink">
              <ClockIcon class="size-4" />
              {preview.timing}
            </div>
            <Card.Title class="text-lg">{preview.subject}</Card.Title>
            <Card.Description>{preview.condition}</Card.Description>
          </Card.Header>
          <Card.Content>
            <iframe
              title="Email preview: {preview.subject}"
              srcdoc={preview.html}
              sandbox=""
              class="h-130 w-full rounded-xl border bg-white"
            ></iframe>
          </Card.Content>
        </Card.Root>
      </div>
    {/each}
  </div>

  <div use:reveal class="mt-10 flex justify-center">
    <Button href="/demo/dashboard" size="lg" class="rounded-full">
      {data.redeemed ? 'Back to the owner dashboard' : 'See the owner dashboard'}
      <ArrowRightIcon />
    </Button>
  </div>
</div>
