<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import CheckIcon from '@lucide/svelte/icons/check';
  import MailIcon from '@lucide/svelte/icons/mail';
  import MessageSquareIcon from '@lucide/svelte/icons/message-square';

  const included = [
    {
      title: 'Your signup page, your code, your table card',
      copy: 'We build the branded page, generate the QR, design the printed card and hand it over. The address behind the code never changes, so a card printed today still works in three years.'
    },
    {
      title: 'Every campaign written, sent and watched',
      copy: 'The welcome offer, the four-day nudge, the review request, birthdays, and any one-off you want to send. When a message fails it lands on our worklist, not yours.'
    },
    {
      title: 'Links that land on your own ordering site',
      copy: 'No hardware, no POS integration, no training day — and no cut of the order. Your promo code, honoured by your own till.'
    },
    {
      title: 'Three switches that stay yours',
      copy: 'The ordering link, the reply-to address and the logo, editable from your dashboard any time — plus the welcome offer’s own wording and code. Everything else we keep maintained.'
    }
  ];

  /**
   * A slice of the message ledger, which is the honest version of "we watch
   * every send". The pair of channels is the point: email has a webhook and
   * text does not, so the two columns cannot say the same thing and the panel
   * does not pretend otherwise.
   */
  const ledger = [
    { campaign: 'Welcome offer', channel: 'email', status: 'Delivered', tone: 'good' },
    { campaign: 'Welcome offer', channel: 'text', status: 'Accepted', tone: 'soft' },
    { campaign: 'Day-four nudge', channel: 'email', status: 'Delivered', tone: 'good' },
    { campaign: 'Review request', channel: 'email', status: 'Bounced', tone: 'bad' }
  ];
</script>

<section id="included" class="relative scroll-mt-24 py-24 sm:py-32">
  <div class="mx-auto grid w-full max-w-6xl items-start gap-16 px-6 lg:grid-cols-2">
    <div class="max-w-xl">
      <p use:reveal class="text-sm font-semibold tracking-[0.2em] text-primary-ink uppercase">
        Managed service
      </p>
      <h2
        use:reveal={80}
        class="mt-4 font-display text-[clamp(2.2rem,5vw,3.6rem)] leading-[1.06] font-semibold tracking-tight text-balance"
      >
        We run it.<br />You run the restaurant.
      </h2>
      <p use:reveal={160} class="mt-6 text-lg leading-relaxed text-pretty text-muted-foreground">
        CustomersFly is done-for-you, not another dashboard to babysit. Nobody signs themselves up
        here — we provision the account, set the whole thing running, and keep it running. The only
        thing that changes in your day is who walks back through the door.
      </p>

      <ul class="mt-10 flex flex-col gap-5">
        {#each included as { title, copy }, i (title)}
          <li use:reveal={200 + i * 80} class="flex items-start gap-4">
            <span
              class="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary-ink"
            >
              <CheckIcon class="size-3.5" />
            </span>
            <div>
              <p class="font-semibold">{title}</p>
              <p class="mt-1 text-sm leading-relaxed text-pretty text-muted-foreground">{copy}</p>
            </div>
          </li>
        {/each}
      </ul>
    </div>

    <!-- The ledger, which is what "we watch every send" actually looks like. -->
    <div use:reveal={240} class="relative mx-auto w-full max-w-md lg:sticky lg:top-28">
      <div
        class="absolute -top-8 -right-4 z-10 rotate-3 animate-float rounded-2xl border bg-card px-4 py-3 shadow-lg shadow-foreground/8 [--float-rotate:3deg]"
        aria-hidden="true"
      >
        <p class="text-xs text-muted-foreground">Click-through rate</p>
        <p class="font-display text-2xl font-semibold text-primary-ink">48%</p>
      </div>

      <div class="rounded-3xl border bg-card p-6 shadow-xl shadow-foreground/8" aria-hidden="true">
        <div class="border-b pb-4">
          <p class="text-sm font-semibold">Every message, one ledger</p>
          <p class="mt-0.5 text-xs text-muted-foreground">Sofia R. &middot; joined 12 days ago</p>
        </div>

        <ul class="flex flex-col divide-y">
          {#each ledger as { campaign, channel, status, tone } (campaign + channel)}
            <li class="flex items-center gap-3 py-3.5">
              <span
                class="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"
              >
                {#if channel === 'email'}
                  <MailIcon class="size-3.5" />
                {:else}
                  <MessageSquareIcon class="size-3.5" />
                {/if}
              </span>
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-medium">{campaign}</p>
                <p class="text-xs text-muted-foreground">by {channel}</p>
              </div>
              <span
                class={[
                  'shrink-0 rounded-full px-2.5 py-1 text-[0.7rem] font-medium',
                  tone === 'good' && 'bg-primary/15 text-primary-ink',
                  tone === 'soft' && 'bg-muted text-muted-foreground',
                  tone === 'bad' && 'bg-destructive/10 text-destructive'
                ]}
              >
                {status}
              </span>
            </li>
          {/each}
        </ul>

        <p
          class="mt-1 rounded-2xl bg-muted/60 p-3.5 text-xs leading-relaxed text-pretty text-muted-foreground"
        >
          Email reports back, so a bounce reads as one and we chase it. A text only ever tells us it
          was accepted by the carrier — so that is all this says about it, rather than a tick it has
          not earned.
        </p>
      </div>
    </div>
  </div>
</section>
