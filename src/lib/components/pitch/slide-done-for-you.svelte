<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import CheckIcon from '@lucide/svelte/icons/check';
  import MailIcon from '@lucide/svelte/icons/mail';
  import MessageSquareIcon from '@lucide/svelte/icons/message-square';
  import SlideShell from './slide-shell.svelte';
  import type { SlideProps } from './slides';

  /**
   * What we actually run, in the handbook's terms. Two things this list used to
   * claim and no longer does: an automated monthly summary email (that send is
   * still done by hand — it is Phase 3 work), and "reminders by email and
   * text", which overstates a switch that ships off.
   */
  const included = [
    {
      title: 'Branded signup page & printed pieces',
      copy: 'We build your VIP club page and print the window poster, counter cards, box stickers, tray cards and table tents that point at it.'
    },
    {
      title: 'Campaigns written, sent & watched',
      copy: 'Welcome and birthday offers go out on email and text; the review request texts too. Reminder texts stay off until you ask for them — every switch that spends money is yours.'
    },
    {
      title: 'Ordering links that route to you',
      copy: 'Every offer links straight to your own ordering site, promo code ready. No new hardware, no POS integration, no training day.'
    },
    {
      title: 'Every send recorded, every failure worked',
      copy: 'The ledger holds what went out, to whom, on which channel. Nothing retries itself — a failed send lands on our worklist, not on yours.'
    }
  ];

  // A slice of the message ledger, the surface that replaced the summary email
  // in this slide. Statuses are the ledger's own: sent, failed, skipped.
  const ledger = [
    { who: 'Sofia R.', kind: 'Welcome offer', channel: 'sms', status: 'sent' },
    { who: 'Sofia R.', kind: 'Welcome offer', channel: 'email', status: 'sent' },
    { who: 'Marcus D.', kind: 'Reminder', channel: 'email', status: 'sent' },
    { who: 'Priya N.', kind: 'Review request', channel: 'sms', status: 'sent' },
    { who: 'Tom H.', kind: 'Birthday offer', channel: 'sms', status: 'failed' }
  ];

  let { index = 0 }: SlideProps = $props();
</script>

<SlideShell eyebrow="Managed service" {index} layout="split">
  {#snippet title()}
    We run it.<br />You run the restaurant.
  {/snippet}
  {#snippet aside()}
    <ul class="flex flex-col gap-3.5">
      {#each included as { title, copy }, i (title)}
        <li use:reveal={200 + i * 80} class="flex items-start gap-4">
          <span
            class="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary-ink"
          >
            <CheckIcon class="size-3.5" />
          </span>
          <div>
            <p class="font-semibold">{title}</p>
            <p class="mt-1 text-sm leading-snug text-muted-foreground">{copy}</p>
          </div>
        </li>
      {/each}
    </ul>

    <!-- Said here rather than left for the handover: it is the one consequence
         of the shared number an owner has to hear before they sign. -->
    <p use:reveal={540} class="mt-6 border-t pt-4 text-sm leading-relaxed text-muted-foreground">
      Texts go out from one verified toll-free number shared by every restaurant we run — which is
      why each message leads with your name, and why a guest who replies STOP stops hearing from
      all of us, not only from you.
    </p>
    <p use:reveal={600} class="mt-3 text-sm text-muted-foreground">
      Coming next: win-back campaigns and multi-location support — your list is already collecting
      the data for them.
    </p>
  {/snippet}

  <!-- the message ledger, which is where "what went out" actually lives -->
  <div use:reveal={280} class="relative mx-auto w-full max-w-md" aria-hidden="true">
    <div
      class="absolute -top-6 -right-3 rotate-3 animate-float rounded-2xl border bg-card px-4 py-3 shadow-lg shadow-foreground/8 [--float-rotate:3deg]"
    >
      <p class="text-xs text-muted-foreground">Click-through rate</p>
      <p class="font-display text-2xl font-semibold text-primary-ink">48%</p>
    </div>

    <div class="rounded-3xl border bg-card p-5 shadow-xl shadow-foreground/8">
      <div class="border-b pb-4">
        <p class="text-sm font-semibold">Messages</p>
        <p class="text-xs text-muted-foreground">Every send, both channels, newest first</p>
      </div>
      <ol class="flex flex-col divide-y">
        {#each ledger as row, i (i)}
          <li class="flex items-center gap-3 py-2.5">
            <span
              class="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"
            >
              {#if row.channel === 'sms'}
                <MessageSquareIcon class="size-3.5" />
              {:else}
                <MailIcon class="size-3.5" />
              {/if}
            </span>
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-medium">{row.who}</p>
              <p class="text-xs text-muted-foreground">{row.kind}</p>
            </div>
            <span
              class={[
                'rounded-full px-2 py-0.5 text-[0.65rem] font-medium',
                row.status === 'failed'
                  ? 'bg-destructive/12 text-destructive'
                  : 'bg-primary/15 text-primary-ink'
              ]}
            >
              {row.status}
            </span>
          </li>
        {/each}
      </ol>
      <p class="border-t pt-3.5 text-xs leading-snug text-muted-foreground">
        The failed one is on our worklist. Nothing here retries itself.
      </p>
    </div>
  </div>
</SlideShell>
