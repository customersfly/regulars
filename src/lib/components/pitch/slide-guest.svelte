<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import MailIcon from '@lucide/svelte/icons/mail';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import { Badge } from '$lib/components/ui/badge';
  import Bullet from './bullet.svelte';
  import FakeQr from './fake-qr.svelte';
  import { countOf } from '$lib/format';
  import { segments, septets } from '$lib/sms';
  import { sampleWelcomeSms } from '$lib/components/landing/welcome-text.svelte';
  import SlideShell from './slide-shell.svelte';
  import { GENERIC } from './prospects';
  import type { SlideProps } from './slides';

  let { prospect = null, index = 0 }: SlideProps = $props();
  const who = $derived(prospect ?? GENERIC);

  // The count is not quoted: `segments` is the same function the send bills against.
  const welcomeSms = $derived(sampleWelcomeSms(who.name));
</script>

<SlideShell eyebrow="What your guests see" {index} layout="split">
  {#snippet title()}
    A gift, not a newsletter.
  {/snippet}
  {#snippet lede()}
    The moment a guest joins, the gift is already on its way, by email and by text. Free tiramisu,
    an appetizer, whatever you choose.
  {/snippet}

  {#snippet aside()}
    <ul class="flex flex-col gap-3 text-muted-foreground">
      <Bullet>Branded to your restaurant, sent the moment they join</Bullet>
      <Bullet>A promo code your own checkout honours, and a link that proves they used it</Bullet>
      <Bullet>No expiry date to miss: the offer waits until they are ready</Bullet>
      <Bullet>One email reminder on day four if the link goes unused</Bullet>
    </ul>
  {/snippet}

  <!-- the two messages, at the size a guest reads them -->
  <div class="flex flex-col gap-4" aria-hidden="true">
    <div use:reveal={200} class="rounded-3xl bg-background p-5 shadow-hard">
      <div class="flex items-center justify-between gap-3 pb-3">
        <p class="text-sm font-bold">Welcome text</p>
        <p class="text-xs text-muted-foreground">sent at signup</p>
      </div>
      <div class="rounded-3xl rounded-bl-md bg-card px-4 py-3 text-sm leading-[1.5] text-pretty">
        {welcomeSms}
      </div>
      <div class="mt-3 flex items-center justify-between gap-3 border-t border-border pt-3">
        <p class="text-xs text-muted-foreground">
          {septets(welcomeSms)} of 160 characters
        </p>
        <Badge variant="ink" size="sm" class="py-0.5 font-bold">
          {countOf(segments(welcomeSms), 'segment')}
        </Badge>
      </div>
    </div>

    <div use:reveal={280} class="rounded-3xl bg-background p-5 shadow-hard">
      <div class="flex items-center gap-2 text-xs text-muted-foreground">
        <MailIcon class="size-3.5" />
        Welcome to the family, Sofia
      </div>
      <p class="mt-2.5 text-lg font-bold">Your gift: free tiramisu on your next order</p>
      <div class="mt-3.5 flex items-center gap-3.5 rounded-xl bg-card p-3">
        <FakeQr class="size-16 shrink-0 text-foreground" />
        <div>
          <p class="text-sm font-bold">Order &amp; claim your gift &rarr;</p>
          <p class="mt-0.5 text-xs text-muted-foreground">
            Use code <span class="font-bold">TIRAMISU</span> at checkout
          </p>
        </div>
      </div>
      <div class="mt-3.5 flex items-center gap-2.5 border-t border-border pt-3.5">
        <CircleCheckIcon class="size-4 shrink-0" />
        <p class="text-xs text-muted-foreground">
          The tap on that link is what your dashboard counts: once, the first time.
        </p>
      </div>
    </div>
  </div>
</SlideShell>
