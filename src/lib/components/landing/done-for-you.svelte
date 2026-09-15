<script lang="ts">
  import MailIcon from '@lucide/svelte/icons/mail';
  import MessageSquareIcon from '@lucide/svelte/icons/message-square';

  const included = [
    {
      title: 'Your signup page, your code, your table card',
      copy: 'Built, printed and handed over. The address behind the code never changes, so a card printed today still works in three years.'
    },
    {
      title: 'Every message written, sent and watched',
      copy: 'Welcome, nudge, review request, birthdays, and any one-off you want to send. A failed send lands on our worklist, not yours.'
    },
    {
      title: 'Nothing to install',
      copy: 'No hardware, no POS integration, no training day. Your promo code, honoured by your own till.'
    },
    {
      // Reconcile against the handbook's "What an owner can change" before editing.
      title: 'The parts that stay yours',
      copy: 'The offers, up to five for guests to pick from. Your ordering link, your logo, and whether a message also goes by text. Everything else is ours to run.'
    }
  ];

  // A slice of the message ledger. Email has a webhook and text does not, so
  // the two channels must not claim the same thing.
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
      <h2
        class="mt-4 font-display text-[clamp(2.2rem,5vw,3.6rem)] leading-[1.06] font-semibold tracking-tight text-balance"
      >
        We run it.<br />You run the restaurant.
      </h2>
      <p class="mt-6 text-lg leading-relaxed text-pretty text-muted-foreground">
        Nobody signs themselves up here. We set the account up, set it running and keep it running.
        The only thing that changes in your day is who walks back through the door.
      </p>

      <ul class="mt-10 border-t">
        {#each included as { title, copy } (title)}
          <li class="border-b py-5">
            <p class="font-semibold">{title}</p>
            <p class="mt-1 text-sm leading-relaxed text-pretty text-muted-foreground">{copy}</p>
          </li>
        {/each}
      </ul>
    </div>

    <div class="relative mx-auto w-full max-w-md lg:sticky lg:top-28">
      <div class="rounded-3xl border bg-card p-6 shadow-xl shadow-foreground/8" aria-hidden="true">
        <div class="border-b pb-4">
          <p class="text-sm font-semibold">Every message, one ledger</p>
          <p class="mt-0.5 text-xs text-muted-foreground">
            Sample guest &middot; joined 12 days ago
          </p>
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
          Email reports back, so a bounce reads as one and we chase it. A text only tells us the
          carrier accepted it, so that is all it says.
        </p>
      </div>
    </div>
  </div>
</section>
