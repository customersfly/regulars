<script lang="ts">
  import { BIRTHDAY_SEND_HOUR } from '#lib/stages.js';
  import { clockHour } from '#lib/wall-clock.js';
  import Mark from '#lib/components/mark.svelte';
  import SectionHead from './section-head.svelte';

  // What is in the box, set as the lines of one printed sheet. Reconcile with the handbook
  // before editing: every line is something the code does today.
  const included = [
    {
      title: 'QR signup pages',
      copy: 'One page and QR code per restaurant, with partner QR codes and friends’ links that credit whoever sent the guest.',
    },
    {
      title: 'Welcome offers',
      copy: 'Up to five gifts, each with an optional promo code for the till, sent by email and text the minute a guest joins.',
    },
    {
      title: 'Follow-ups',
      copy: 'A reminder while a gift sits unused. It and the other follow-ups run hourly, once you switch the schedule on.',
    },
    {
      title: 'Review requests',
      copy: 'A day or so after a welcome gift is used, a link to the restaurant’s Google reviews.',
    },
    {
      title: 'Referrals',
      copy: 'Once switched on, guests who did not come through a partner get a link for friends, and a reward when a friend uses their gift, up to five each by default.',
    },
    {
      title: 'Birthdays',
      copy: `A treat on the day for guests who gave a birthday, from ${clockHour(BIRTHDAY_SEND_HOUR)} local time, once a year.`,
    },
    {
      title: 'One-time campaigns',
      copy: 'An offer drop or an announcement, sent now or at a set time, to every guest who agreed.',
    },
    {
      title: 'Owner dashboard',
      copy: 'Signups, offers used and Google reviews over 7, 30 or 90 days, one restaurant at a time.',
    },
    {
      title: 'Operator console',
      copy: 'Set restaurants up, look guests up, send a failed message again and see when each job last ran.',
    },
    {
      title: 'Email and text',
      copy: 'Resend for email, Twilio for texts. Without keys, development prints every message in the terminal.',
    },
    {
      title: 'A demo',
      copy: 'A walk-through restaurant anyone can join as a guest, then see from the owner’s side.',
    },
    {
      title: 'A handbook and a deck',
      copy: 'An operator’s manual for running it day to day, and a slide deck for pitching it to a restaurant.',
    },
  ];

  // The stub below the perforation: the part you tear off and keep.
  const yours = {
    title: 'The parts that stay yours',
    copy: 'MIT licensed. Your guests live in your own Postgres, it deploys to Cloudflare Workers, and no platform sits between you and your data.',
  };

  const TITLE = 'text-[1.375rem] leading-[1.05] font-bold tracking-tight text-balance';
  const COPY = 'leading-relaxed text-pretty text-muted-foreground';
</script>

<!-- One printed sheet, not twelve tiles. Its notches are the page's ground showing through, so they
     follow the theme. -->
<section id="included" class="px-4 py-16 sm:px-6 sm:py-20 lg:px-10">
  <div class="mx-auto flex w-full max-w-7xl flex-col gap-8">
    <SectionHead
      title="Everything in the box."
      lede="One toolkit for a single dining room or a group of them. Read any part, keep what you need, change the rest."
    />

    <div class="rounded-3xl bg-card text-card-foreground shadow-hard">
      <div
        class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b-2 border-dashed border-border px-5 pt-5 pb-4 text-caption font-bold tracking-[0.14em] text-muted-foreground uppercase sm:px-8"
      >
        <p class="flex items-center gap-2 text-foreground">
          <Mark class="size-6 translate-y-px" />
          What’s in the box
        </p>
        <p>Free to run and change</p>
      </div>

      <!-- Three columns of the sheet from `lg`, ruled apart; one under the other below. -->
      <ul class="grid lg:grid-cols-3">
        {#each included as { title, copy }, i (title)}
          <li
            class={[
              'flex flex-col gap-2 px-5 py-6 sm:px-8 lg:gap-3 lg:py-8',
              i > 0 && 'border-t border-dashed border-border',
              i < 3 && 'lg:border-t-0',
              i % 3 > 0 && 'lg:border-l',
            ]}
          >
            <h3 class={TITLE}>{title}</h3>
            <p class={COPY}>{copy}</p>
          </li>
        {/each}
      </ul>

      <!-- The perforation, as the gift ticket draws it: a 22px notch punched at each end and
           dashes in the ink at 30%, stopping short of each notch. -->
      <div class="relative" aria-hidden="true">
        <span
          class="absolute top-0 -left-[11px] size-[22px] -translate-y-1/2 rounded-full bg-background"
        ></span>
        <span
          class="absolute inset-x-4 top-0 -translate-y-1/2 border-t-2 border-dashed border-[color-mix(in_oklab,var(--foreground)_30%,transparent)]"
        ></span>
        <span
          class="absolute top-0 -right-[11px] size-[22px] -translate-y-1/2 rounded-full bg-background"
        ></span>
      </div>

      <!-- On the sheet's column lines: the title under the first, the copy under the rest. -->
      <div class="grid gap-2 px-5 py-6 sm:px-8 lg:grid-cols-3 lg:items-baseline lg:gap-0 lg:px-0">
        <h3 class={[TITLE, 'lg:px-8']}>{yours.title}</h3>
        <p class={[COPY, 'lg:col-span-2 lg:px-8']}>{yours.copy}</p>
      </div>
    </div>
  </div>
</section>
