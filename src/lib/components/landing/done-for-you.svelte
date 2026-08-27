<script lang="ts">
  import { reveal } from '$lib/actions/reveal';
  import CheckIcon from '@lucide/svelte/icons/check';
  import MailIcon from '@lucide/svelte/icons/mail';

  const included = [
    {
      title: 'Branded signup page & QR materials',
      copy: 'We build your VIP club page and handle the printed table cards.'
    },
    {
      title: 'Campaigns written, sent & monitored',
      copy: 'Welcome offers, reminders, and review requests go out automatically — we watch every send.'
    },
    {
      title: 'Ordering links that route to you',
      copy: 'Every offer links straight to your own ordering site. No new hardware, no POS integration, no training day.'
    },
    {
      title: 'A monthly summary you can read in a minute',
      copy: 'What went out, who came back, and what it earned — in plain numbers.'
    }
  ];
</script>

<section class="relative py-24 sm:py-32">
  <div class="mx-auto grid w-full max-w-6xl items-center gap-16 px-6 lg:grid-cols-2">
    <div class="max-w-xl">
      <p use:reveal class="text-sm font-semibold tracking-[0.2em] text-primary-ink uppercase">
        Managed service
      </p>
      <h2
        use:reveal={80}
        class="mt-4 font-display text-[clamp(2.2rem,5vw,3.6rem)] leading-[1.06] font-semibold tracking-tight text-balance"
      >
        We run it. You run the restaurant.
      </h2>
      <p use:reveal={160} class="mt-6 text-lg leading-relaxed text-pretty text-muted-foreground">
        CustomersFly is done-for-you, not another dashboard to babysit. We set it up, manage every
        campaign, and keep improving it — so the only thing that changes in your day is who walks
        back through the door.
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
              <p class="mt-1 text-sm leading-relaxed text-muted-foreground">{copy}</p>
            </div>
          </li>
        {/each}
      </ul>
    </div>

    <!-- monthly summary email mock -->
    <div use:reveal={240} class="relative mx-auto w-full max-w-md" aria-hidden="true">
      <div
        class="absolute -top-6 -right-4 rotate-3 animate-float rounded-2xl border bg-card px-4 py-3 shadow-lg shadow-foreground/8 [--float-rotate:3deg]"
      >
        <p class="text-xs text-muted-foreground">Click-through rate</p>
        <p class="font-display text-2xl font-semibold text-primary-ink">48%</p>
      </div>

      <div class="rounded-3xl border bg-card p-6 shadow-xl shadow-foreground/8">
        <div class="flex items-center gap-3 border-b pb-4">
          <div
            class="flex size-10 items-center justify-center rounded-full bg-primary/15 text-primary-ink"
          >
            <MailIcon class="size-4.5" />
          </div>
          <div>
            <p class="text-sm font-semibold">Your March results</p>
            <p class="text-xs text-muted-foreground">CustomersFly monthly summary</p>
          </div>
        </div>
        <div class="flex flex-col gap-4 pt-4 text-sm">
          <div class="flex items-center justify-between">
            <span class="text-muted-foreground">New VIP members</span>
            <span class="font-semibold">128</span>
          </div>
          <div class="flex items-center justify-between">
            <span class="text-muted-foreground">Welcome offers sent</span>
            <span class="font-semibold">128</span>
          </div>
          <div class="flex items-center justify-between">
            <span class="text-muted-foreground">Reminders sent</span>
            <span class="font-semibold">44</span>
          </div>
          <div class="flex items-center justify-between">
            <span class="text-muted-foreground">Review requests sent</span>
            <span class="font-semibold">58</span>
          </div>
          <div class="flex items-center justify-between">
            <span class="text-muted-foreground">Net new Google reviews</span>
            <span class="font-semibold">+25</span>
          </div>
          <div class="mt-1 flex items-center justify-between rounded-xl bg-primary/12 px-3.5 py-3">
            <span class="font-medium">Ordering links used</span>
            <span class="font-display text-lg font-semibold text-primary-ink">61</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</section>
