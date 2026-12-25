<script lang="ts">
  import { reveal } from '#lib/attachments/reveal.js';
  import { Badge } from '#lib/components/ui/badge/index.js';
  import { STAGE_TIMING } from '#lib/stages.js';
  import { DAY_MS } from '#lib/wall-clock.js';
  import MailIcon from '@lucide/svelte/icons/mail';
  import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
  import GiftIcon from '@lucide/svelte/icons/gift';
  import SlideShell from './slide-shell.svelte';
  import { SAMPLE, SAMPLE_WELCOME_SMS } from './sample.js';

  let { index }: { index: number } = $props();
</script>

<SlideShell
  eyebrow="What your guests see"
  {index}
  layout="split"
  points={[
    'Branded to your restaurant, sent the moment they join',
    'A promo code your own checkout honours, and a link that shows they used it',
    'No expiry date to miss: the offer waits until they are ready',
    `One email reminder from day ${STAGE_TIMING.reminder.opens / DAY_MS} if the gift goes unused`,
  ]}
>
  {#snippet title()}
    A gift, not a newsletter.
  {/snippet}
  {#snippet lede()}
    The moment a guest joins, the gift is already on its way, by email and by text. Free tiramisu,
    an appetizer, whatever you choose.
  {/snippet}

  <!-- The two messages at the size a guest reads them: a picture, hidden from a screen reader. -->
  <div class="flex flex-col gap-4" aria-hidden="true">
    <div {@attach reveal(200)} class="rounded-3xl bg-background p-5 shadow-hard">
      <div class="flex items-center justify-between gap-3 pb-3">
        <p class="text-sm font-bold">Welcome text</p>
        <p class="text-xs text-muted-foreground">sent at signup</p>
      </div>
      <div
        class="rounded-3xl rounded-bl-md bg-card px-4 py-3 text-sm leading-normal text-pretty [overflow-wrap:anywhere]"
      >
        {SAMPLE_WELCOME_SMS}
      </div>
      <div class="mt-3 flex items-center justify-between gap-3 border-t border-border pt-3">
        <p class="text-xs text-muted-foreground">{SAMPLE_WELCOME_SMS.length} of 160 characters</p>
        <Badge variant="ink" size="sm">One text</Badge>
      </div>
    </div>

    <div {@attach reveal(280)} class="rounded-3xl bg-background p-5 shadow-hard">
      <div class="flex items-center gap-2 text-xs text-muted-foreground">
        <MailIcon class="size-3.5" />
        Welcome to {SAMPLE.name}: your gift is inside
      </div>
      <p class="mt-2.5 text-lg font-bold">Your gift: free tiramisu on your next order</p>
      <div class="mt-3.5 flex items-center gap-3.5 rounded-xl bg-card p-3">
        <div class="shrink-0 rounded-md bg-white p-1.5">
          <GiftIcon class="size-13 p-2" />
        </div>
        <div>
          <p class="text-sm font-bold">Order online &rarr;</p>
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
